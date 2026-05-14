# @livemdx/mcp

LiveMDX MCP server — standalone Model Context Protocol server for AI assistant integration.

## Usage

```bash
npx @livemdx/mcp
```

This starts the LiveMDX daemon (if not already running) and connects it via the Model Context Protocol over STDIO, exposing the `live_mdx` tool to AI assistants.

### Claude Desktop / Claude Code

```bash
claude mcp add livemdx npx @livemdx/mcp
```

### Cursor

Add to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "livemdx": {
      "command": "npx",
      "args": ["@livemdx/mcp"]
    }
  }
}
```

## What it does

The `live_mdx` tool accepts `{ channel, cwd, mdx, openBrowser }` — it compiles MDX content, opens a live preview in the browser (optional), and returns the view URL, compilation ID, and any warnings or runtime errors.

## How it differs from `livemdx` (CLI)

- `@livemdx/mcp` sets `LIVEMDX_INLINE_COMPILE=1` to avoid Worker thread path issues when loaded through symlinks/npx
- It is a pure MCP transport package with no CLI subcommands
- `livemdx` (the CLI package) includes additional commands: `start`, `stop`, `status`, `init`, `add`, `ls`

## Requirements

- Node.js >= 18
