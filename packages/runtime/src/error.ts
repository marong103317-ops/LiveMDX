export const ORPHAN_TIMEOUT_MS = 300000;

export interface RuntimeErrorPayload {
  kind: 'runtime_error';
  channel?: string;
  compilationId: string;
  message: string;
  stack?: string;
}

export interface ErrorQueueEntry {
  compilationId: string;
  message: string;
  stack?: string;
  timestamp: number;
}

export class ErrorQueue {
  private entries: ErrorQueueEntry[] = [];
  private orphanTimer: ReturnType<typeof setTimeout> | null = null;

  push(entry: Omit<ErrorQueueEntry, 'timestamp'>): void {
    this.entries.push({ ...entry, timestamp: Date.now() });
    this.scheduleOrphanCleanup();
  }

  size(): number {
    return this.entries.length;
  }

  drainForCompilation(compilationId: string): ErrorQueueEntry[] {
    const matched = this.entries.filter((e) => e.compilationId === compilationId);
    this.entries = this.entries.filter((e) => e.compilationId !== compilationId);
    return matched;
  }

  private scheduleOrphanCleanup(): void {
    if (this.orphanTimer) return;
    this.orphanTimer = setTimeout(() => {
      const cutoff = Date.now() - ORPHAN_TIMEOUT_MS;
      this.entries = this.entries.filter((e) => e.timestamp > cutoff);
      this.orphanTimer = null;
      if (this.entries.length > 0) {
        this.scheduleOrphanCleanup();
      }
    }, ORPHAN_TIMEOUT_MS);
  }
}

export function captureError(error: unknown, compilationId: string, channel?: string): RuntimeErrorPayload {
  var m = '', s;

  if (typeof error === 'object' && error !== null) {
    var e = error as any;
    if (e instanceof Error) {
      m = e.message;
      s = e.stack;
    } else if ('reason' in e && e.reason instanceof Error) {
      m = e.reason.message;
      s = e.reason.stack;
    } else if ('message' in e && !('stack' in e)) {
      m = e.message;
    }
  }

  if (!m) m = String(error);

  return { kind: 'runtime_error', compilationId: compilationId, message: m, stack: s, channel: channel };
}

export function setupErrorHandlers(opts: {
  ws: { send: (data: string) => void; readyState: number };
  channel: string;
  compilationId: string;
}): void {
  function send(p: any) {
    if (opts.ws.readyState === WebSocket.OPEN) opts.ws.send(JSON.stringify(p));
  }

  window.addEventListener('error', function(event: ErrorEvent) {
    send(captureError(event, opts.compilationId, opts.channel));
  });

  window.addEventListener('unhandledrejection', function(event: PromiseRejectionEvent) {
    send(captureError(event, opts.compilationId, opts.channel));
  });

  window.onerror = function(msg, _s, _l, _c, err) {
    send(captureError(err || new Error(String(msg)), opts.compilationId, opts.channel));
  };
}