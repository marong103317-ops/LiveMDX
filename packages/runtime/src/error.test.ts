// ref: docs/design/test-cases.md RT-05, RT-06
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  captureError,
  setupErrorHandlers,
  ORPHAN_TIMEOUT_MS,
  ErrorQueue,
} from './error.js';

describe('Runtime error capture — capture & orphan timeout (RT-05, RT-06)', () => {
  let mockWs: any;
  let capturedMessages: any[];

  beforeEach(() => {
    capturedMessages = [];
    mockWs = {
      send: vi.fn((msg: string) => capturedMessages.push(JSON.parse(msg))),
      readyState: 1, // WebSocket.OPEN = 1
    };
    vi.stubGlobal('WebSocket', { OPEN: 1, CONNECTING: 0, CLOSING: 2, CLOSED: 3 });
    vi.stubGlobal('window', { onerror: null, addEventListener: vi.fn() });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('constants', () => {
    it('ORPHAN_TIMEOUT_MS is 300000 (5 minutes)', () => {
      expect(ORPHAN_TIMEOUT_MS).toBe(300000);
    });
  });

  describe('captureError', () => {
    it('returns an error object with kind, compilationId, message, stack', () => {
      const err = new Error('boom');
      err.stack = 'Error: boom\n    at Component (file.tsx:10:5)';

      const result = captureError(err, 'comp-123');
      expect(result).toHaveProperty('kind', 'runtime_error');
      expect(result).toHaveProperty('compilationId', 'comp-123');
      expect(result).toHaveProperty('message', 'boom');
      expect(result).toHaveProperty('stack');
    });

    it('extracts message from ErrorEvent-like object', () => {
      const event = {
        message: 'Uncaught ReferenceError: foo is not defined',
      };

      const result = captureError(event, 'comp-456');
      expect(result.kind).toBe('runtime_error');
      expect(result.message).toContain('ReferenceError');
    });

    it('extracts message from Error object', () => {
      const reason = new Error('async fail');
      const result = captureError(reason, 'comp-789');
      expect(result.message).toBe('async fail');
    });
  });

  describe('setupErrorHandlers (RT-05)', () => {
    it('registers window error and unhandledrejection handlers', () => {
      const addEventListenerSpy = vi.fn();
      const windowObj: Record<string, any> = { onerror: null, addEventListener: addEventListenerSpy };
      vi.stubGlobal('window', windowObj);

      setupErrorHandlers({ ws: mockWs, channel: 'ch-test', compilationId: 'cid-test' });

      expect(addEventListenerSpy).toHaveBeenCalledWith('error', expect.any(Function));
      expect(addEventListenerSpy).toHaveBeenCalledWith('unhandledrejection', expect.any(Function));
      expect(typeof windowObj.onerror).toBe('function');
    });

    it('window.onerror sends error over WebSocket', () => {
      const sendSpy = vi.fn();
      const mockWsSend = { send: sendSpy, readyState: 1 };
      let capturedOnError: any = null;
      const windowObj: Record<string, any> = { onerror: null, addEventListener: vi.fn() };

      vi.stubGlobal('window', windowObj);

      setupErrorHandlers({ ws: mockWsSend, channel: 'ch-err', compilationId: 'cid-err' });
      capturedOnError = windowObj.onerror;

      // Simulate window.onerror
      capturedOnError('test error', 'file.ts', 10, 5, new Error('boom'));

      expect(sendSpy).toHaveBeenCalled();
      const sent = JSON.parse(sendSpy.mock.calls[0][0]);
      expect(sent.kind).toBe('runtime_error');
      expect(sent.message).toBe('boom');
      expect(sent.channel).toBe('ch-err');
    });

    it('sends error over WebSocket with correct format', () => {
      const sendSpy = vi.fn();
      const mockWsSend = { send: sendSpy, readyState: 1 };

      // Manually call the error handler callback
      const addEventListenerSpy = vi.fn((_event: string, handler: Function) => {
        handler({ message: 'something broke' });
      });

      vi.stubGlobal('window', {
        onerror: null,
        addEventListener: addEventListenerSpy,
      });

      setupErrorHandlers({ ws: mockWsSend, channel: 'ch-err', compilationId: 'cid-err' });

      // The handler should be called when an error occurs, which is triggered
      // in the addEventListener above
      expect(sendSpy).toHaveBeenCalled();
      const sent = JSON.parse(sendSpy.mock.calls[0][0]);
      expect(sent).toHaveProperty('kind', 'runtime_error');
      expect(sent).toHaveProperty('channel', 'ch-err');
      expect(sent).toHaveProperty('compilationId', 'cid-err');
      expect(sent).toHaveProperty('message');
    });
  });

  describe('orphan error timeout (RT-06)', () => {
    it('adds error to pending queue', () => {
      const queue = new ErrorQueue();
      queue.push({ compilationId: 'c1', message: 'err1' } as any);
      expect(queue.size()).toBe(1);
    });

    it('removes orphan errors after 5 minutes', () => {
      const queue = new ErrorQueue();
      queue.push({ compilationId: 'c1', message: 'err1' } as any);

      vi.advanceTimersByTime(ORPHAN_TIMEOUT_MS + 1000);

      expect(queue.size()).toBe(0);
    });

    it('pendingRuntimeErrors attached to next matching MCP poll', () => {
      const queue = new ErrorQueue();
      queue.push({ compilationId: 'c1', message: 'err-a' } as any);
      queue.push({ compilationId: 'c2', message: 'err-b' } as any);

      const pending = queue.drainForCompilation('c1');
      expect(pending).toHaveLength(1);
      expect(pending[0].message).toBe('err-a');
      expect(queue.size()).toBe(1);
    });

    it('drainForCompilation returns empty array for unknown compilationId', () => {
      const queue = new ErrorQueue();
      queue.push({ compilationId: 'c1', message: 'err' } as any);

      const pending = queue.drainForCompilation('c99');
      expect(pending).toEqual([]);
      expect(queue.size()).toBe(1);
    });
  });
});
