// Tiny IndexedDB key-value store for progress. Falls back to doing nothing if blocked.

const DB = 'chagok';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function load<T>(key: string): Promise<T | null> {
  try {
    const db = await open();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

const timers = new Map<string, number>();

/** Debounced write (per key) so a burst of moves becomes one save. */
export function save(key: string, value: unknown) {
  window.clearTimeout(timers.get(key));
  timers.set(key, window.setTimeout(async () => {
    try {
      const db = await open();
      db.transaction(STORE, 'readwrite').objectStore(STORE).put(value, key);
    } catch {
      /* private mode or storage blocked: play on without saving */
    }
  }, 400));
}

export async function clear(key: string) {
  try {
    const db = await open();
    db.transaction(STORE, 'readwrite').objectStore(STORE).delete(key);
  } catch {
    /* ignore */
  }
}
