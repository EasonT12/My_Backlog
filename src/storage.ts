import type { Series } from './backlog';

/**
 * Where the backlog is saved. The app only talks to this interface, so the
 * browser-only store can later be swapped for a server-backed one.
 */
export interface BacklogStore {
  load(): Series[];
  save(series: Series[]): void;
}

const STORAGE_KEY = 'manga-backlog';
const SCHEMA_VERSION = 1;

interface StoredBacklog {
  version: number;
  series: Series[];
}

export function createLocalStore(storage: Storage = window.localStorage): BacklogStore {
  return {
    load() {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw) as StoredBacklog;
        return parsed.version === SCHEMA_VERSION && Array.isArray(parsed.series) ? parsed.series : [];
      } catch {
        // Corrupt data should not lock the user out of the app.
        return [];
      }
    },
    save(series) {
      const payload: StoredBacklog = { version: SCHEMA_VERSION, series };
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    },
  };
}
