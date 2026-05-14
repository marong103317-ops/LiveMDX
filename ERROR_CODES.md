# LiveMDX Error Code Dictionary (v1.0)

This document lists every error code produced by the LiveMDX daemon pipeline, organized by category. All error codes are defined in `packages/core/src/protocol/errors.ts` and documented in `docs/design/error-codes.md`.

---

## 1. Compilation Errors

Emitted as structured `CompilationError` objects in MCP tool responses (`status: "error"`) or via WebSocket `compile_error` messages.

| Error Code | Description | When It Occurs | Suggested Resolution |
| :--- | :--- | :--- | :--- |
| `COMPILE_TIMEOUT` | Compilation timeout fuse | Worker thread exceeds the **8-second** hard limit during esbuild bundling | Check MDX for expensive computation libraries or infinite loops. Simplify component logic or split components. |
| `MEMORY_LIMIT` | Memory overflow fuse | Worker thread memory usage exceeds **512 MB** | Check for loading massive JSON datasets or extremely large lists. Use lazy loading or virtual lists instead. |
| `RESOURCE_EXCEEDS_LIMIT` | Binary resource too large | Imported image (png/jpg/svg/gif) or font (woff2) exceeds **10 KB** | Resize/compress the asset locally so it stays under 10 KB and triggers automatic data URI inlining. External URL escape is not supported. |
| `BLACKLISTED_MODULE` | Blacklisted module intercepted | Attempt to `import` or `require` a `.node` native module, `electron`, `node-gyp`, or other blacklisted dependency | The pipeline runs in a browser webview. Remove the native dependency and use browser-native APIs or web alternatives. |
| `PATH_TRAVERSAL` | Path traversal protection | `import` or `require` path contains `..` that escapes the `cwd` root directory | Move the dependency inside the project directory, or import it from `node_modules`. |
| `MODULE_NOT_FOUND` | Dependency resolution failure | esbuild failed to resolve the target module within `cwd` or `node_modules` | Verify the module name for typos, or run `npm install` in the project directory. |
| `SYNTAX_ERROR` | MDX/JSX syntax error | MDX parser or esbuild cannot parse the source text | Use the attached `line` and `column` to inspect JSX closure, MDX syntax, or import statements. |

---

## 2. Runtime Errors

Captured by the browser runtime (`window.onerror` / `unhandledrejection`) and reported back to the daemon via WebSocket. They are returned in the next MCP response as `pendingRuntimeErrors`.

| Error Type | Structure | Trigger Scenario | Daemon Handling |
| :--- | :--- | :--- | :--- |
| `RuntimeError` | `{ compilationId, message, stack? }` | Uncaught JS exception or Promise rejection inside the rendered view | Stored in the channel's pending error queue. If the channel receives no new MCP call within **5 minutes**, the errors are moved to orphan logs and are no longer actively delivered. |

> **Note**: CSP violations (e.g., blocked cross-origin `fetch`, external image loads) will appear as browser console warnings but typically do not trigger `onerror`. If you observe a blank page or missing data, check your code against the CSP boundaries before assuming a runtime error.

---

## 3. System-Level Errors

These occur during MCP tool invocation or WebSocket connection setup and are not associated with a specific compilation line/column.

| Error Code | Description | When It Occurs | Suggested Resolution |
| :--- | :--- | :--- | :--- |
| `TOKEN_INVALID` | Authentication failure | WebSocket connection is missing the `?token=` query parameter, or the token does not match (MCP over STDIO does not require a token) | Check the contents of `~/.livemdx/token` and ensure the client reads and passes the latest valid token. |
| `VERSION_MISMATCH` | Major version incompatibility | The VSIX extension requires a daemon major version that does not match the currently running daemon | Stop the current daemon (`npx livemdx stop`) and restart with the latest version (`npx livemdx@latest start`). |
| `DAEMON_NOT_READY` | Daemon not ready | MCP request arrives while the daemon process is not running or is still initializing | Run `npx livemdx start` first and poll `/__health` until it returns HTTP 200. |
| `CHANNEL_LIMIT` | Channel / watch limit reached | A single daemon has exceeded **50** file watchers or the LRU compilation cache has reached **100** entries | The system auto-evicts the oldest resources. No manual intervention is required, but note that some channels will lose file-watch hot-reload capability until freed. |

---

## 4. CSP Runtime Enforcement Reference

While CSP violations do not produce structured error codes, they are the core of LiveMDX's security model. When authoring MDX, observe these boundaries:

| Violation | CSP Directive | Browser Behavior | Coding Red Line |
| :--- | :--- | :--- | :--- |
| Dynamic code execution | `script-src` (no `unsafe-eval`) | `eval()`, `new Function()` throw a security exception | **Never** use dynamic code execution. Use static JSON configuration or data-driven patterns. |
| External API requests | `connect-src ws://127.0.0.1:* http://localhost:* https://localhost:*` | `fetch('https://api.example.com')` is cancelled | **Never** request non-localhost APIs. Only `localhost` dev services are allowed. |
| External image loading | `img-src 'self' data:` | `<img src="https://...">` shows a broken icon | **Never** reference external image URLs. Use only locally inlined images under 10 KB. |
| External WebSocket | `connect-src` as above | `new WebSocket('wss://...')` handshake failure | **Never** create external WebSocket connections. For long-lived connections, connect only to the local daemon. |