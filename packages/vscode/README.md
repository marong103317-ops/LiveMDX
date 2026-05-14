# LiveMDX for VS Code

LiveMDX view shell — preview MDX content in real-time from a VS Code WebviewPanel.

## Features

- **Live MDX Preview** — Opens a side panel that renders your MDX content as you edit
- **Zero-config setup** — Runs `npx livemdx start` automatically; no manual daemon management
- **Secure** — Localhost-only HTTP with token-based auth; no compiler logic in the extension
- **Node.js 18+** required

## Usage

1. Open a VS Code workspace containing `.mdx` files
2. Run the command **LiveMDX: Open View** (`Ctrl+Shift+P` → `LiveMDX: Open View`)
3. A side panel opens showing your rendered MDX content

The extension automatically:
- Checks your Node.js version (must be >= 18)
- Starts the LiveMDX daemon (`npx livemdx start`) if not already running
- Connects the WebviewPanel to the daemon's HTTP view endpoint

## Requirements

- VS Code `^1.96.0`
- Node.js `>= 18`

## Extension Settings

This extension contributes no settings.

## Known Issues

- The daemon must be installed separately via npm (`npm install -g livemdx` or `npx livemdx`)
- First launch may be slow while npm downloads the daemon

## Release Notes

See [CHANGELOG.md](CHANGELOG.md).
