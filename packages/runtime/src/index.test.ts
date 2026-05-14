// ref: docs/design/test-cases.md RT-04, WS connect, error reporting
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./replace.js', () => ({
  render: vi.fn(),
  executeReplace: vi.fn(),
  showWarningBanner: vi.fn(),
  hasInteractiveElements: vi.fn(),
}));

vi.mock('./error.js', () => ({
  setupErrorHandlers: vi.fn(),
  ErrorQueue: vi.fn(),
  captureError: vi.fn(),
  ORPHAN_TIMEOUT_MS: 300000,
}));

import { render } from './replace.js';
import { setupErrorHandlers } from './error.js';

describe('Runtime entry point — WS connect, message routing, error reporting (RT-04)', () => {
  let mockWsInstance: any;
  let MockWebSocket: any;
  let mockDoc: any;
  let mockWin: any;

  function getWs(): any {
    return MockWebSocket.mock.instances[0];
  }

  beforeEach(() => {
    vi.clearAllMocks();

    mockWsInstance = {
      send: vi.fn(),
      close: vi.fn(),
      readyState: 1,
      onopen: null as any,
      onmessage: null as any,
      onclose: null as any,
      onerror: null as any,
    };

    MockWebSocket = vi.fn(function(this: any) {
      return Object.assign(this, mockWsInstance);
    }) as any;
    MockWebSocket.OPEN = 1;
    MockWebSocket.CONNECTING = 0;
    MockWebSocket.CLOSING = 2;
    MockWebSocket.CLOSED = 3;

    vi.stubGlobal('WebSocket', MockWebSocket);

    const bannerEl = { style: {}, textContent: '', className: '', innerHTML: '' };
    mockDoc = {
      open: vi.fn(),
      write: vi.fn(),
      close: vi.fn(),
      querySelector: vi.fn().mockReturnValue(null),
      querySelectorAll: vi.fn().mockReturnValue([]),
      getElementById: vi.fn().mockReturnValue(null),
      createElement: vi.fn(() => ({ ...bannerEl, style: {}, textContent: '', className: '', innerHTML: '' })),
      body: { appendChild: vi.fn(), style: {}, innerHTML: '' },
      title: '',
      activeElement: null,
    };

    mockWin = {
      scrollY: 0,
      scrollTo: vi.fn(),
      document: mockDoc,
      location: {
        port: '3456',
        pathname: '/v/test-channel',
        search: '?token=test-token-abc',
      },
      addEventListener: vi.fn(),
      onerror: null,
    };

    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', mockWin);
    vi.stubGlobal('location', mockWin.location);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function loadRuntime() {
    return import('./index.js');
  }

  it('connects WebSocket with URL including port, channel, and token', async () => {
    await loadRuntime();

    expect(MockWebSocket).toHaveBeenCalledTimes(1);
    expect(MockWebSocket).toHaveBeenCalledWith(
      'ws://127.0.0.1:3456/v/test-channel?token=test-token-abc',
    );
  });

  it('routes render message to render() function', async () => {
    await loadRuntime();

    const renderMsg = {
      kind: 'render',
      compilationId: 'comp-123',
      html: '<html><body>New Content</body></html>',
    };

    getWs().onmessage({ data: JSON.stringify(renderMsg) });

    expect(render).toHaveBeenCalledWith(
      '<html><body>New Content</body></html>',
      'comp-123',
    );
  });

  it('RT-04: routes render message and calls render() without extra delay logic in index layer', async () => {
    await loadRuntime();

    const renderMsg = {
      kind: 'render',
      compilationId: 'comp-rt04',
      html: '<html><body><h1>Instant</h1></body></html>',
    };

    getWs().onmessage({ data: JSON.stringify(renderMsg) });

    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith(
      '<html><body><h1>Instant</h1></body></html>',
      'comp-rt04',
    );
  });

  it('routes compile_error message to error panel rendering in DOM', async () => {
    await loadRuntime();

    const errorBanner = { style: {}, textContent: '', className: '', innerHTML: '' };
    mockDoc.createElement = vi.fn(() => errorBanner);

    const errorMsg = {
      kind: 'compile_error',
      compilationId: 'comp-456',
      errors: [
        {
          code: 'SYNTAX_ERROR',
          message: 'Unexpected token',
          file: 'test.mdx',
          line: 5,
          column: 10,
        },
      ],
    };

    getWs().onmessage({ data: JSON.stringify(errorMsg) });

    expect(mockDoc.createElement).toHaveBeenCalledWith('div');
    expect(errorBanner.className).toContain('le');
    expect(mockDoc.body.appendChild).toHaveBeenCalled();
  });

  it('calls setupErrorHandlers with WebSocket instance and channel info', async () => {
    await loadRuntime();

    expect(setupErrorHandlers).toHaveBeenCalledTimes(1);

    const callArgs = (setupErrorHandlers as any).mock.calls[0][0];
    expect(callArgs.ws).toBe(getWs());
    expect(callArgs.channel).toBe('test-channel');
    expect(callArgs).toHaveProperty('compilationId');
  });

  it('injects window.__LIVE_MDX_CHANNEL__ with channel name', async () => {
    await loadRuntime();

    expect(mockWin.__LIVE_MDX_CHANNEL__).toBe('test-channel');
  });

  it('injects window.__LIVE_MDX_COMPILATION_ID__', async () => {
    await loadRuntime();

    expect(mockWin).toHaveProperty('__LIVE_MDX_COMPILATION_ID__');
  });

  it('updates window.__LIVE_MDX_COMPILATION_ID__ on render message', async () => {
    await loadRuntime();

    const renderMsg = {
      kind: 'render',
      compilationId: 'comp-789',
      html: '<html></html>',
    };

    getWs().onmessage({ data: JSON.stringify(renderMsg) });

    expect(mockWin.__LIVE_MDX_COMPILATION_ID__).toBe('comp-789');
  });

  it('handles connected message without error', async () => {
    await loadRuntime();

    const connectedMsg = { kind: 'connected' };

    expect(() => {
      getWs().onmessage({ data: JSON.stringify(connectedMsg) });
    }).not.toThrow();
  });

  it('handles malformed JSON message gracefully', async () => {
    await loadRuntime();

    expect(() => {
      getWs().onmessage({ data: 'not-json' });
    }).not.toThrow();
  });

  it('handles message with unknown kind gracefully', async () => {
    await loadRuntime();

    expect(() => {
      getWs().onmessage({ data: JSON.stringify({ kind: 'unknown_kind' }) });
    }).not.toThrow();
  });

  it('sets __LIVE_MDX_COMPILATION_ID__ before calling render', async () => {
    const callOrder: string[] = [];

    (render as any).mockImplementation((_html: string, compilationId: string) => {
      callOrder.push(`render:${compilationId}`);
      callOrder.push(`global:${mockWin.__LIVE_MDX_COMPILATION_ID__}`);
    });

    await loadRuntime();

    const renderMsg = {
      kind: 'render',
      compilationId: 'comp-order',
      html: '<html></html>',
    };

    getWs().onmessage({ data: JSON.stringify(renderMsg) });

    expect(callOrder).toEqual(['render:comp-order', 'global:comp-order']);
  });
});