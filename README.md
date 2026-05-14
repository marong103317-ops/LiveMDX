# LiveMDX

> LiveMDX —— 本地 MDX 编译与推送守护进程，专为 AI 辅助实时预览设计。

LiveMDX 是一个本地长驻的编译与推送管道。它接收 MDX 文本（由 AI 生成或用户编写），基于项目中真实的 `node_modules` 上下文进行编译，并立即将完整的自包含 HTML 文档推送到浏览器或 IDE 视图中。

---

## 环境要求

- **Node.js >= 18**

---

## 安装

```bash
npm install -g livemdx
```

或者无需全局安装，直接按需运行：

```bash
npx livemdx
```

---

## 快速开始

1. 后台启动守护进程：

   ```bash
   npx livemdx start
   ```

2. 通过 MCP 工具 `live_mdx` 推送 MDX 内容（参见下方 MCP 集成）。

3. 守护进程编译你的 MDX，从项目的 `node_modules` 中打包依赖，注入 CSP 头，并将完整的自包含 HTML 页面推送到浏览器或 IDE 视图。

4. 访问 `http://127.0.0.1:{port}/v/{channel}?token={token}` 查看页面。

### 本地开发演示

```bash
# 克隆仓库后执行
node demo.mjs
```

启动后会输出一个 URL，在浏览器中打开即可看到 `example/index.mdx` 的渲染效果。修改该文件后页面会自动刷新。

---

## CLI 命令参考

| 命令 | 说明 |
| :--- | :--- |
| `livemdx` | 前台守护进程（MCP STDIO + HTTP/WS）。无子命令时的默认模式，供 AI 宿主直接调用。 |
| `livemdx start` | 后台启动守护进程（`LIVEMDX_DAEMON=1` 分离进程），端口和 token 写入 `~/.livemdx/`。 |
| `livemdx status` | 查看守护进程是否运行中（检查 PID 锁文件和端口）。 |
| `livemdx stop` | 停止运行中的守护进程。 |

---

## MCP 集成

LiveMDX 暴露一个 MCP 工具：`live_mdx`。将以下配置加入你的 AI 宿主（VS Code、Cursor 等）的 MCP 服务器配置即可使用：

```json
{
  "mcpServers": {
    "LiveMDX": {
      "command": "npx",
      "args": ["-y", "livemdx"],
      "env": {}
    }
  }
}
```

### 工具：`live_mdx`

**输入：**

```typescript
{
  channel: string;   // 唯一会话 ID
  cwd: string;       // 项目根目录绝对路径
  mdx: string;       // 待编译的 MDX 内容
}
```

**成功响应：**

```typescript
{
  status: "success";
  compilationId: string;
  viewUrl: string;
  warnings?: string[];
  pendingRuntimeErrors?: RuntimeError[];
}
```

**错误响应：**

```typescript
{
  status: "error";
  compilationId: string;
  errors: CompilationError[];
  pendingRuntimeErrors?: RuntimeError[];
}
```

### 认证

- **MCP over STDIO**：无需 token。STDIO 是本地信任通道，无攻击面。
- **HTTP / WebSocket 连接**：需要 256 位随机 token（守护进程启动时生成，存储在 `~/.livemdx/token`）。通过查询参数 `?token=...` 传递。

---

## VS Code 扩展

LiveMDX 同时提供 VSIX 扩展（`livemdx-vscode`），作为纯视图外壳：

1. 安装 VSIX 扩展。
2. 扩展自动检测 Node.js >= 18，按需启动守护进程并等待健康检查（`/__health`）。
3. 创建指向 `http://127.0.0.1:{port}/v/{channel}?token={token}` 的 `WebviewPanel`。
4. 扩展中**不含任何编译逻辑**——仅渲染守护进程的输出。

---

## 安全模型

LiveMDX 在平台层面实施安全策略，而非通过额外的抽象层。

### 网络隔离

守护进程仅绑定 `127.0.0.1`，操作系统阻止外部网络访问。

### Token 认证

启动时生成 256 位随机 token 并写入 `~/.livemdx/token`。所有 WebSocket 和 HTTP 视图连接必须携带此 token。

### 内容安全策略 (CSP)

每个编译输出的 HTML 都包含严格的 CSP 头：

```
default-src 'self' data:;
script-src 'self' 'unsafe-inline';
connect-src 'self' ws://127.0.0.1:* http://127.0.0.1:*;
img-src 'self' data:;
```

此举强制：
- **禁止 `eval()` 和 `new Function()`** —— 浏览器层面拦截（`script-src` 不含 `unsafe-eval`）
- **禁止外部 API 调用** —— `fetch`/`XHR` 仅允许同源和本地服务
- **禁止外部图片** —— 仅允许内联 `data:` URI 或小于 10KB 的自托管资源
- **禁止外部 WebSocket** —— 仅允许本地守护进程的 WS 连接

### iframe 残余风险（已知限制）

**iframe 不受 CSP sandbox 保护。** AI 生成的 `<iframe>` 元素按原样渲染。同源策略虽然限制了跨域访问，但 iframe 仍可作为点击劫持或 UI 伪造的载体。这是已知且被接受的残余风险。用户在渲染 AI 生成的内容前应评估其可信度。

### 编译隔离

每次编译在独立的 `worker_thread` 中执行，具有硬限制：
- **内存**：512 MB（`maxOldGenerationSizeMb`）
- **时间**：8 秒（超时终止 worker）
- **路径**：不能越过 `cwd` 根目录
- **模块**：黑名单拦截原生模块（`.node`、`electron`、`node-gyp` 等）

---

## 设计文档

- [系统设计](docs/design/system-design.md) —— 总体目标和五项原则
- [架构](docs/design/architecture.md) —— 技术栈、monorepo 布局、模块职责
- [协议](docs/design/protocol.md) —— MCP / WS 消息格式和错误码
- [错误码](ERROR_CODES.md) —— 完整错误码参考
- [验收标准](docs/design/acceptance.md) —— 发布门禁

---

## 许可证

MIT
