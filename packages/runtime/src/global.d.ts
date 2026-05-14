/**
 * Runtime global type declarations.
 *
 * The LiveMDX daemon injects a small runtime script into every compiled HTML page.
 * These globals are set by the runtime at page load (channel from URL path, compilationId
 * on each render message received via WebSocket) and read by error handlers for reporting.
 */

interface Window {
  /** Channel ID extracted from the URL path segment. Set once at page load. */
  __LIVE_MDX_CHANNEL__?: string;
  /** Compilation ID received from the latest WebSocket render message. Updated on each render. */
  __LIVE_MDX_COMPILATION_ID__?: string;
}