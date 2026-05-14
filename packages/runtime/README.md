# @livemdx/runtime

LiveMDX browser runtime for page updates.

This package provides the client-side JavaScript (<2KB, zero-dependency) that runs in the browser to receive live MDX updates via WebSocket and replace the page content in-place.

## How it works

The runtime is inlined into the HTML output during compilation (via `core`'s prebuild step). When loaded in the browser, it:

1. Reads the channel ID from the URL path
2. Connects a WebSocket to `ws://host:port/v/{channel}?token={token}`
3. Handles two message types:
   - **`render`** — performs a full `document.open/write/close` replacement with scroll/focus restoration
   - **`compile_error`** — displays an error overlay
4. Captures runtime errors (`window.onerror`, `unhandledrejection`) and sends them back over WebSocket
5. Before replacing, checks for interactive elements (`input`, `textarea`, `video`, `canvas`) and shows a warning banner with an 800ms delay

## Build

```bash
pnpm build
# -> dist.js (minified, <2KB)
```

## Note

This package is not meant to be consumed directly — it is inlined into `@livemdx/core` during the monorepo build process.
