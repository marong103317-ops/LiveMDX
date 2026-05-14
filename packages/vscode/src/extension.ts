// ref: docs/design/architecture.md §4.3
import type { ExtensionContext } from 'vscode';
import { window, commands } from 'vscode';
import { checkNodeVersion, ensureDaemonRunning, stopDaemon } from './daemon.js';
import { createLiveMdxPanel, disposeAllPanels } from './view.js';

/**
 * Activates the LiveMDX VS Code extension.
 *
 * Registers the `livemdx.openView` command which:
 * 1. Pre-checks that Node.js >= 18 is installed (VS-01).
 * 2. Ensures the daemon is running, spawning it if necessary (VS-02).
 * 3. Creates a WebviewPanel pointing to the daemon's HTTP endpoint (VS-03).
 *
 * @param context - The VS Code extension context, used to register disposables.
 */
export function activate(context: ExtensionContext): void {
  console.log('livemdx-vscode activated');

  /** Default channel ID used when user invokes `livemdx.openView`. */
  const DEFAULT_CHANNEL = 'default';

  const disposable = commands.registerCommand('livemdx.openView', async () => {
    try {
      // ── VS-01: Node version pre-check ──
      const versionError = checkNodeVersion();
      if (versionError !== null) {
        await window.showErrorMessage(versionError);
        return;
      }

      // ── VS-02: Daemon watchdog ──
      const daemonInfo = await ensureDaemonRunning();

      // ── VS-03: Webview secure connection ──
      createLiveMdxPanel(DEFAULT_CHANNEL, daemonInfo);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unknown error occurred while opening LiveMDX view.';
      console.error('livemdx-vscode: openView failed:', message);
      await window.showErrorMessage(`LiveMDX: ${message}`);
    }
  });

  context.subscriptions.push(disposable);
}

/**
 * Deactivates the LiveMDX VS Code extension.
 *
 * Disposes all active WebviewPanels and gracefully stops the daemon
 * if it was spawned by this extension instance.
 */
export function deactivate(): void {
  disposeAllPanels();

  stopDaemon().catch((err) => {
    console.error('livemdx-vscode: error stopping daemon:', err);
  });
}
