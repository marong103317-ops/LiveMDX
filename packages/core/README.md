# @livemdx/core

LiveMDX daemon engine — the core server that compiles MDX, serves views, and exposes an MCP interface.

## Architecture

A single Node.js process running a Fastify HTTP/WebSocket server with compilation isolated in `worker_threads` (512MB / 8s hard limits).

### Modules

| Module | Responsibility |
|--------|---------------|
| `daemon` | HTTP/WS server, port binding (4737-4747, 127.0.0.1 only), state file management |
| `channel/` | Channel registry, WebSocket connection manager, file watcher (chokidar, 300ms debounce), LRU cache (100 entries), idle GC (30s) |
| `compiler/` | MDX compilation pipeline: SHA256 fingerprinting, worker thread isolation, esbuild bundling, HTML assembly with CSP injection |
| `gateway/` | Two transport flavors: WebSocket push and HTTP/SSE (for Claude Code/Cursor), token-based auth (256-bit) |
| `mcp/` | Model Context Protocol server — exposes `live_mdx` tool: `{ channel, cwd, mdx, openBrowser }` |
| `config/` | Discovers `livemdx` field from workspace `package.json` |
| `protocol/` | Error codes and schemas matching the LiveMDX protocol spec |

### Key features

- **Prebuilt assets** — runtime JS and CSS are inlined at build time (zero file I/O in production)
- **CSP injection** — every HTML output includes a strict CSP: no `unsafe-eval`, localhost-only `connect-src`
- **Resource inlining** — images <10KB become base64 data URIs, CSS is collected into `<style>` tags
- **Module blacklist** — blocks `.node`, `electron`, `node-gyp`, and path traversal outside `cwd`

## Usage

```typescript
import { startDaemon, stopDaemon, compile } from '@livemdx/core';

// Start the daemon
const { port, token } = await startDaemon();

// Compile MDX
const result = await compile('channel-1', '/path/to/project', '# Hello');
// -> { viewUrl, compilationId, warnings, pendingRuntimeErrors }
```

## Build

```bash
pnpm build
# Runs prebuild (inline runtime + styles), then esbuild
```
