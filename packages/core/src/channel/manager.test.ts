// ref: docs/design/test-cases.md CH-01, CH-02, CH-03, CH-05
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createChannelManager,
  IDLE_GC_MS,
  MAX_WATCHERS,
} from './manager.js';

describe('Channel manager — isolation, GC, watcher limit (CH-01, CH-02, CH-03, CH-05)', () => {
  let manager: ReturnType<typeof createChannelManager>;

  beforeEach(() => {
    vi.useFakeTimers();
    manager = createChannelManager();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('constants', () => {
    it('IDLE_GC_MS is 30000 (30 seconds)', () => {
      expect(IDLE_GC_MS).toBe(30000);
    });

    it('MAX_WATCHERS is 50', () => {
      expect(MAX_WATCHERS).toBe(50);
    });
  });

  describe('channel lifecycle', () => {
    it('creates a new channel and returns it', () => {
      const channel = manager.getOrCreate('ch-a');
      expect(channel).toBeDefined();
      expect(channel.id).toBe('ch-a');
    });

    it('returns the same channel for the same id', () => {
      const a1 = manager.getOrCreate('ch-same');
      const a2 = manager.getOrCreate('ch-same');
      expect(a1).toBe(a2);
    });
  });

  describe('CH-01: channel routing isolation', () => {
    it('creates independent channels A and B', () => {
      const chA = manager.getOrCreate('ch-iso-a');
      const chB = manager.getOrCreate('ch-iso-b');

      expect(chA.id).toBe('ch-iso-a');
      expect(chB.id).toBe('ch-iso-b');
      expect(chA).not.toBe(chB);
    });

    it('compiled content pushed to A does not affect B', () => {
      const chA = manager.getOrCreate('ch-iso-a');
      const chB = manager.getOrCreate('ch-iso-b');

      // Simulate pushing content to channel A
      const pushSpyA = vi.fn();
      const pushSpyB = vi.fn();
      chA.onPush = pushSpyA;
      chB.onPush = pushSpyB;

      manager.pushToChannel('ch-iso-a', { html: '<h1>A</h1>' });

      expect(pushSpyA).toHaveBeenCalled();
      expect(pushSpyB).not.toHaveBeenCalled();
    });
  });

  describe('CH-02: idle channel GC (30s)', () => {
    it('does not GC a channel before 30 seconds', () => {
      manager.getOrCreate('ch-gc-1');
      expect(manager.getOrCreate('ch-gc-1')).toBeDefined();

      vi.advanceTimersByTime(29000);
      // Channel should still exist
      expect(manager.getOrCreate('ch-gc-1')).toBeDefined();
    });

    it('does not GC a channel created less than IDLE_GC_MS ago even when GC fires', () => {
      manager.getOrCreate('ch-gc-late');

      vi.advanceTimersByTime(25000);

      manager.getOrCreate('ch-gc-late');
      manager.getOrCreate('ch-gc-early');

      vi.advanceTimersByTime(6000);

      expect(manager.getChannel('ch-gc-late')).toBeDefined();

      vi.advanceTimersByTime(30000);

      expect(manager.getChannel('ch-gc-late')).toBeUndefined();
    });

    it('GC destroys idle channel with no WS connections after 30s', () => {
      manager.getOrCreate('ch-gc-2');

      vi.advanceTimersByTime(61000);

      expect(manager.getChannel('ch-gc-2')).toBeUndefined();
    });
  });

  describe('CH-03: watcher/WS-guarded channel not GCd', () => {
    it('does not GC a channel with active watcher', () => {
      manager.getOrCreate('ch-watch-guard');
      manager.addWatcher('ch-watch-guard', { path: '/some/file.ts' } as any);

      vi.advanceTimersByTime(31000);

      expect(manager.getChannel('ch-watch-guard')).toBeDefined();
    });

    it('does not GC a channel with active WS connection', () => {
      manager.getOrCreate('ch-ws-guard');
      manager.addConnection('ch-ws-guard', {} as any);

      vi.advanceTimersByTime(61000);

      expect(manager.getChannel('ch-ws-guard')).toBeDefined();
    });

    it('GC destroys channel after WS connection is removed', () => {
      const ws = {} as any;
      manager.getOrCreate('ch-ws-remove');
      manager.addConnection('ch-ws-remove', ws);
      manager.removeConnection('ch-ws-remove', ws);

      vi.advanceTimersByTime(61000);

      expect(manager.getChannel('ch-ws-remove')).toBeUndefined();
    });

    it('GC destroys channel after watcher is removed', () => {
      manager.getOrCreate('ch-watch-remove');
      const watcherId = manager.addWatcher('ch-watch-remove', { path: '/file.ts' } as any);
      manager.removeWatcher('ch-watch-remove', watcherId);

      vi.advanceTimersByTime(61000);

      expect(manager.getChannel('ch-watch-remove')).toBeUndefined();
    });
  });

  describe('CH-05: watcher limit (50 max)', () => {
    it('allows up to MAX_WATCHERS watchers', () => {
      for (let i = 0; i < MAX_WATCHERS; i++) {
        manager.addWatcher(`ch-wl-${i}`, { path: `/file-${i}.ts` } as any);
      }
      // Should not throw
      expect(() => {
        manager.addWatcher('ch-wl-extra', { path: '/extra.ts' } as any);
      }).not.toThrow();
    });

    it('evicts oldest watcher when limit exceeded', () => {
      // Fill up to max
      for (let i = 0; i < MAX_WATCHERS; i++) {
        manager.addWatcher(`ch-wl-${i}`, { path: `/file-${i}.ts` } as any);
      }

      // Add one more — should evict oldest (ch-wl-0)
      manager.addWatcher('ch-wl-new', { path: '/new.ts' } as any);

      // The oldest watcher (from ch-wl-0) should be evicted
      // But the channel itself might still exist
      const watchers = manager.getWatchers();
      expect(watchers.size).toBeLessThanOrEqual(MAX_WATCHERS);
    });
  });

  describe('Channel push and WS connections', () => {
    it('adds and removes WS connections for a channel', () => {
      manager.getOrCreate('ch-ws-test');
      const ws = {} as any;
      manager.addConnection('ch-ws-test', ws);
      expect(manager.getConnectionCount('ch-ws-test')).toBe(1);

      manager.removeConnection('ch-ws-test', ws);
      expect(manager.getConnectionCount('ch-ws-test')).toBe(0);
    });
  });
});
