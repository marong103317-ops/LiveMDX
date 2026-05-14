// ref: docs/design/decisions.md DC-3
// TODO: DC-3 — Channel registry, idle GC (30s), watcher limit (50)

export const IDLE_GC_MS = 30000;
export const MAX_WATCHERS = 50;

export interface Channel {
  id: string;
  wsConnections: Set<any>;
  watchers: Map<string, any>;
  onPush?: (data: any) => void;
  createdAt: number;
}

interface WatcherEntry {
  id: string;
  channelId: string;
  watcher: any;
  lastActivity: number;
}

export function createChannelManager() {
  const channels = new Map<string, Channel>();
  const watchers = new Map<string, WatcherEntry>();
  let watcherCounter = 0;
  let gcTimer: ReturnType<typeof setTimeout> | null = null;

  function startGC() {
    if (gcTimer) return;
    gcTimer = setInterval(() => {
      for (const [id, ch] of channels) {
        const hasWatcher = ch.watchers.size > 0;
        const hasWs = ch.wsConnections.size > 0;
        if (!hasWatcher && !hasWs) {
          if (Date.now() - ch.createdAt > IDLE_GC_MS) {
            channels.delete(id);
          }
        }
      }
    }, IDLE_GC_MS);
  }

  return {
    getOrCreate(id: string): Channel {
      if (channels.has(id)) return channels.get(id)!;
      const ch: Channel = { id, wsConnections: new Set(), watchers: new Map(), createdAt: Date.now() };
      channels.set(id, ch);
      startGC();
      return ch;
    },

    getChannel(id: string): Channel | undefined {
      return channels.get(id);
    },

    addConnection(channelId: string, ws: any) {
      const ch = channels.get(channelId);
      if (ch) ch.wsConnections.add(ws);
    },

    removeConnection(channelId: string, ws: any) {
      const ch = channels.get(channelId);
      if (ch) ch.wsConnections.delete(ws);
    },

    getConnectionCount(channelId: string): number {
      const ch = channels.get(channelId);
      return ch ? ch.wsConnections.size : 0;
    },

    pushToChannel(channelId: string, data: any) {
      const ch = channels.get(channelId);
      if (ch && ch.onPush) ch.onPush(data);
    },

    addWatcher(channelId: string, watcher: any): string {
      // Evict oldest if at limit
      if (watchers.size >= MAX_WATCHERS) {
        let oldest: WatcherEntry | null = null;
        for (const entry of watchers.values()) {
          if (!oldest || entry.lastActivity < oldest.lastActivity) {
            oldest = entry;
          }
        }
        if (oldest) {
          watchers.delete(oldest.id);
          const oldCh = channels.get(oldest.channelId);
          if (oldCh) oldCh.watchers.delete(oldest.id);
        }
      }

      const id = `w-${watcherCounter++}`;
      const entry: WatcherEntry = { id, channelId, watcher, lastActivity: Date.now() };
      watchers.set(id, entry);

      const ch = channels.get(channelId);
      if (ch) ch.watchers.set(id, watcher);

      return id;
    },

    removeWatcher(channelId: string, watcherId: string) {
      watchers.delete(watcherId);
      const ch = channels.get(channelId);
      if (ch) ch.watchers.delete(watcherId);
    },

    getWatchers() {
      return watchers;
    },
  };
}
