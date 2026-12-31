import type { Recovered, WorkspaceStore } from "./store";

/**
 * A copy of unsaved work in this browser, for a tab that closes or crashes
 * before its last save. It is removed as soon as everything is saved.
 *
 * Each tab keeps its own copy and holds a lock while it is open, so a second
 * tab never mistakes a live tab's work for abandoned work.
 */

const PREFIX = "fm-hunt-workspace";
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const WRITE_DELAY_MS = 250;

type Locks = Pick<LockManager, "request" | "query">;
interface Env {
  storage: Storage;
  locks: Locks;
}

function browserEnv(): Env | null {
  try {
    return navigator.locks ? { storage: window.localStorage, locks: navigator.locks } : null;
  } catch {
    // Storage is blocked: autosave still works, only crash recovery is missing.
    return null;
  }
}

const prefixFor = (viewerId: string, huntId: string) => `${PREFIX}:${viewerId}:${huntId}:`;

function readCopy(storage: Storage, key: string): (Recovered & { at: number }) | null {
  try {
    const copy = JSON.parse(storage.getItem(key) ?? "null") as (Recovered & { at: number }) | null;
    return copy && typeof copy.at === "number" && copy.base?.stops && copy.draft?.stops ? copy : null;
  } catch {
    return null;
  }
}

/** Takes the newest copy left by a tab that is gone. It is removed from storage: the new tab now keeps its own. */
export async function takeAbandoned(viewerId: string, huntId: string, env = browserEnv()): Promise<Recovered | null> {
  if (!env) return null;
  const { storage, locks } = env;
  const prefix = prefixFor(viewerId, huntId);
  const held = new Set(((await locks.query()).held ?? []).map((l) => l.name));
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "").filter((k) => k.startsWith(prefix) && !held.has(k));
  const copies = keys.flatMap((key) => {
    const copy = readCopy(storage, key);
    if (copy && Date.now() - copy.at < MAX_AGE_MS) return [{ key, ...copy }];
    storage.removeItem(key);
    return [];
  });
  const newest = copies.sort((a, b) => b.at - a.at)[0];
  if (!newest) return null;
  storage.removeItem(newest.key);
  return { base: newest.base, draft: newest.draft };
}

/** Keeps this tab's copy in step with the store until the returned function is called. */
export function keepCopy(store: WorkspaceStore, viewerId: string, huntId: string, tabId: string, env = browserEnv()): () => void {
  if (!env) return () => {};
  const { storage, locks } = env;
  const key = `${prefixFor(viewerId, huntId)}${tabId}`;
  let release: () => void = () => {};
  const closed = new Promise<void>((resolve) => (release = resolve));
  void locks.request(key, () => closed);
  let timer: ReturnType<typeof setTimeout> | null = null;

  const write = () => {
    timer = null;
    try {
      if (!store.hasUnsaved()) return storage.removeItem(key);
      const { saved, draft } = store.getState();
      storage.setItem(key, JSON.stringify({ at: Date.now(), base: saved, draft } satisfies Recovered & { at: number }));
    } catch {
      // Storage is full or blocked. The page still warns before closing with unsaved work.
    }
  };
  const unsubscribe = store.subscribe(() => {
    timer ??= setTimeout(write, WRITE_DELAY_MS);
  });
  window.addEventListener("pagehide", write);
  write();
  return () => {
    unsubscribe();
    window.removeEventListener("pagehide", write);
    if (timer) clearTimeout(timer);
    write();
    release();
  };
}
