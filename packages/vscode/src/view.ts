// ref: docs/design/architecture.md §4.3, docs/design/test-cases.md VS-03
// WebviewPanel pointing to http://127.0.0.1:{port}/v/{channel}?token={token}

import { window, ViewColumn, type WebviewPanel } from 'vscode';
import type { DaemonInfo } from './daemon.js';

/**
 * Panel view type used as an identifier for LiveMDX webviews.
 * Required by VS Code to manage view lifecycle and restoration.
 */
const VIEW_TYPE = 'livemdxView';

/**
 * Registry of all active LiveMDX panels.
 * Used to dispose all panels on deactivation.
 */
const activePanels = new Set<WebviewPanel>();

/**
 * Creates a VS Code WebviewPanel that loads the LiveMDX view from the daemon.
 *
 * The panel displays the rendered MDX content by embedding an iframe that
 * points to the daemon's HTTP view endpoint with the required auth token.
 *
 * URL format: `http://127.0.0.1:{port}/v/{channel}?token={token}`
 *
 * @param channel - The channel ID identifying the MDX content to display.
 * @param daemonInfo - Port and token from `ensureDaemonRunning()`.
 * @returns The created WebviewPanel instance.
 */
export function createLiveMdxPanel(
  channel: string,
  daemonInfo: DaemonInfo,
): WebviewPanel {
  const { port, token } = daemonInfo;

  // Construct the daemon view URL with auth token as query parameter.
  // Token is required by the daemon's HTTP security middleware (see protocol.md §2).
  const viewUrl = `http://127.0.0.1:${port}/v/${channel}?token=${token}`;

  // Create the panel in the Beside column so it appears next to the active editor.
  const panel = window.createWebviewPanel(
    VIEW_TYPE,
    `LiveMDX: ${channel}`,
    { viewColumn: ViewColumn.Beside },
    {
      enableScripts: true,
      retainContextWhenHidden: true, // Preserve state when tab is not visible
      localResourceRoots: [],
    },
  );

  // Set the panel content to a full-window iframe pointing to the daemon.
  // Using an iframe isolates the view's CSP from the VS Code extension host.
  panel.webview.html = buildPanelHtml(viewUrl, channel);

  // Track this panel for cleanup
  activePanels.add(panel);

  // When the user closes the panel tab, remove from registry
  panel.onDidDispose(() => {
    activePanels.delete(panel);
  });

  return panel;
}

/**
 * Builds the minimal HTML that loads the LiveMDX view in an iframe.
 *
 * The iframe takes 100% of the panel area, so the MDX content fills the view.
 * The border/margin reset ensures seamless visual integration.
 *
 * @param viewUrl - The full daemon URL with token.
 * @param channel - Channel name, used for the page title.
 * @returns Complete HTML string for the webview.
 */
function buildPanelHtml(viewUrl: string, channel: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>LiveMDX — ${escapeHtml(channel)}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; overflow: hidden; }
    iframe { width: 100%; height: 100%; border: none; }
  </style>
</head>
<body>
  <iframe src="${escapeHtmlAttr(viewUrl)}" sandbox="allow-scripts allow-same-origin"></iframe>
</body>
</html>`;
}

/**
 * Escapes special characters for safe insertion in HTML text content.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escapes a value for safe use in an HTML attribute (double-quoted).
 */
function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Disposes all active LiveMDX panels.
 *
 * Called during extension deactivation to clean up resources.
 * Safe to call multiple times — disposed panels are automatically
 * removed from the active set.
 */
export function disposeAllPanels(): void {
  for (const panel of activePanels) {
    panel.dispose();
  }
  activePanels.clear();
}