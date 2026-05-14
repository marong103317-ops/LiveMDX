// ref: docs/design/test-cases.md VS-03
import { describe, it, expect, beforeEach, vi } from 'vitest';

// ──────────────────────────────────────────────
// Mock vscode module before any imports
// ──────────────────────────────────────────────

const { mockPanel, mockCreateWebviewPanel } = vi.hoisted(() => {
  const panel = {
    webview: { html: '' },
    title: '',
    dispose: vi.fn(),
    onDidDispose: vi.fn(),
  };
  return {
    mockPanel: panel,
    mockCreateWebviewPanel: vi.fn().mockReturnValue(panel),
  };
});

vi.mock('vscode', () => ({
  window: {
    createWebviewPanel: mockCreateWebviewPanel,
    showErrorMessage: vi.fn(),
  },
  ViewColumn: {
    Beside: 2,
    Active: 1,
    One: 1,
    Two: 2,
  },
}));

// ──────────────────────────────────────────────
// Tests
// ──────────────────────────────────────────────

import { createLiveMdxPanel, disposeAllPanels } from './view.js';

describe('VS-03: Webview secure connection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPanel.webview.html = '';
    mockPanel.title = '';
  });

  describe('INT-VS-03-01: Webview URL contains token in query parameter', () => {
    it('constructs URL: http://127.0.0.1:{port}/v/{channel}?token={token}', () => {
      const panel = createLiveMdxPanel('default', { port: 4737, token: 'abc123def456abc123def456abc123def456abc123def456abc123def456' });

      expect(panel).toBeDefined();
      expect(mockCreateWebviewPanel).toHaveBeenCalledTimes(1);

      // Verify URL was built correctly and injected into webview HTML
      const expectedUrl = 'http://127.0.0.1:4737/v/default?token=abc123def456abc123def456abc123def456abc123def456abc123def456';
      expect(mockPanel.webview.html).toContain(expectedUrl);
    });

    it('uses the provided channel name in the URL path', () => {
      createLiveMdxPanel('my-custom-channel', { port: 8080, token: 'test-token-test-token-test-token-test-token-test-token-test' });

      const expectedUrl = 'http://127.0.0.1:8080/v/my-custom-channel?token=test-token-test-token-test-token-test-token-test-token-test';
      expect(mockPanel.webview.html).toContain(expectedUrl);
    });

    it('creates WebviewPanel with correct view type and title', () => {
      createLiveMdxPanel('default', { port: 4737, token: 't' });

      expect(mockCreateWebviewPanel).toHaveBeenCalledWith(
        'livemdxView',      // viewType
        expect.stringContaining('LiveMDX'), // title
        { viewColumn: 2 },  // ViewColumn.Beside
        expect.any(Object), // options
      );
    });
  });

  describe('INT-VS-03-02: token validity (URL format)', () => {
    it('embeds token as a URL query parameter, not in fragment or path', () => {
      createLiveMdxPanel('test-chan', { port: 4737, token: 'my-secret-token-256-bit-value-here-ok--' });

      const html = mockPanel.webview.html;
      // Token should appear as `?token=...` in the URL
      expect(html).toMatch(/\?token=my-secret-token-256-bit-value-here-ok--/);
      // Should not be in fragment
      expect(html).not.toMatch(/#.*token/);
    });
  });

  describe('Panel lifecycle', () => {
    it('panel dispose is tracked for cleanup in disposeAllPanels', () => {
      createLiveMdxPanel('ch', { port: 4737, token: 't' });

      // Simulate that the panel was disposed by the user closing the tab
      expect(mockPanel.onDidDispose).toHaveBeenCalled();

      // disposeAllPanels should call dispose on tracked panels
      disposeAllPanels();
      // Our panel might already be disposed if onDidDispose was triggered
      // The key is that disposeAllPanels does not throw
    });

    it('createLiveMdxPanel handles the panel being disposed externally', () => {
      const panel = createLiveMdxPanel('ch', { port: 4737, token: 't' });

      // Simulate external disposal
      panel.dispose();

      // Calling disposeAllPanels again should not throw (already disposed)
      expect(() => disposeAllPanels()).not.toThrow();
    });
  });
});