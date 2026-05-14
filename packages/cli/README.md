# livemdx

LiveMDX CLI — daemon management and MCP server for live MDX previews.

## Installation

```bash
npm install -g livemdx
```

## Usage

```
npx livemdx          Start foreground MCP mode (for AI assistants/STDIO)
npx livemdx start    Start background daemon
npx livemdx stop     Stop background daemon
npx livemdx status   Show daemon status (port, PID, version)
npx livemdx init     Generate .mcp.json for Claude or Cursor
npx livemdx add      Install packages into @livemdx/components workspace
npx livemdx ls       List installed component dependencies
```

### MCP mode (default)

Running `npx livemdx` without a subcommand starts the daemon in foreground MCP mode, communicating over STDIO. This is used by AI coding assistants (Claude Code, Cursor, etc.) via the Model Context Protocol.

### Background daemon

```bash
livemdx start   # Detach and run in background
livemdx stop    # SIGTERM -> SIGKILL (5s timeout), clean state files
livemdx status  # Check if daemon is running
```

The daemon binds to `127.0.0.1:4737` (range 4737-4747) and writes state to `~/.livemdx/`.

## Integration

### Claude Code

```bash
npx livemdx init
# Generates .mcp.json with the livemdx tool configured
```

### Cursor

```bash
npx livemdx init --target cursor
# Generates .cursor/mcp.json
```

## Requirements

- Node.js >= 18
