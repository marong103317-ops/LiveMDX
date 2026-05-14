# LiveMDX — AGENTS.md

Pre-design phase. All planning lives in `docs/design/`. No source code, manifests, or build config exist yet.

## Source of truth

Read `docs/design/` in this order:
1. `system-design.md` — overall intent and five principles
2. `architecture.md` — tech stack, monorepo layout, module ownership
3. `protocol.md` — MCP / WS message schemas and error codes
4. `test-cases.md` — test matrix organized by module
5. `acceptance.md` — hard release gates

If prose and plans conflict during implementation, executable config/build wins.

## Planned architecture

- **Monorepo** via pnpm workspace
- **4 packages**: `core` (daemon engine), `cli` (commander entry), `vscode` (pure view shell), `runtime` (<2KB browser JS)
- **Stack**: TypeScript 5.x strict, Node.js >=18, esbuild, @mdx-js/mdx, @modelcontextprotocol/sdk, Fastify + @fastify/websocket, chokidar, commander
- Daemon: single process, compile isolated in `worker_threads` (512MB / 8s hard limits)
- Auth: STDIO trust + 256-bit token for HTTP/WS (Bearer for HTTP reserved, query param for WS)
- CSP: injected into every HTML output — no `unsafe-eval`, localhost-only connect, no external images

## Key commands

```json
// package.json "engines": { "node": ">=18" }
// pnpm-workspace.yaml: packages/*/

$ pnpm install            # install all workspace packages
$ pnpm build              # runtime → core (incl. prebuild) → cli → vscode
$ pnpm typecheck          # tsc -b with project references
$ pnpm test               # vitest run (unit tests only in Phase 1)
$ pnpm --filter <pkg> build   # single package
```

Build order matters: `runtime` must build before `core` (core's prebuild inlines `runtime/dist.js` into `src/compiler/_runtime.ts`).

Expected CLI: `npx livemdx` (foreground/MCP) | `start` (background) | `status` | `stop`.

## Conventions

- No adapter / whitelist / config system — defaults are baked in, not configured.
- No HMR — every push is full `document.open/write/close` replacement.
- Runtime must always be <2KB, zero-dependency, pure DOM API.
- VSIX must never import compiler logic.
- Design docs should be kept in sync with implementation. If a change contradicts a design doc, update the doc.
