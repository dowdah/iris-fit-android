import type { TryOnMode } from '../tryOnMode';

export type HistoryKind = 'browsed' | 'tried';
export type HistoryClearKind = HistoryKind | 'all';
export type BrowseHistoryEntry = { productId: string; atMs: number };
export type TryOnHistoryEntry = BrowseHistoryEntry & { mode: TryOnMode };
export type ActivityHistory = {
  browsed: readonly BrowseHistoryEntry[];
  tried: readonly TryOnHistoryEntry[];
};
export type ActivityStatus = 'loading' | 'ready' | 'error';
export type ActivityHistoryState = ActivityHistory & { status: ActivityStatus; clearing: boolean };

type Slot = 0 | 1;
type HistorySnapshot = ActivityHistory & { version: 1; revision: number; purgePrevious: boolean };
type Storage = {
  readSlot: (slot: Slot) => Promise<string | null>;
  writeSlot: (slot: Slot, contents: string) => Promise<void>;
  removeSlot: (slot: Slot) => Promise<void>;
};

const MAX_HISTORY_ENTRIES = 30;
const EMPTY_HISTORY: ActivityHistory = { browsed: [], tried: [] };
const MAX_DATE_MS = 8_640_000_000_000_000;
const PRODUCT_ID = /^[a-z0-9-]+$/u;

function isHistoryEntry(item: unknown): item is BrowseHistoryEntry {
  if (!item || typeof item !== 'object') return false;
  const { productId, atMs } = item as Partial<BrowseHistoryEntry>;
  return typeof productId === 'string' && PRODUCT_ID.test(productId)
    && typeof atMs === 'number' && Number.isSafeInteger(atMs) && atMs >= 0 && atMs <= MAX_DATE_MS;
}

function isTryOnEntry(item: unknown): item is TryOnHistoryEntry {
  if (!isHistoryEntry(item)) return false;
  const { mode } = item as Partial<TryOnHistoryEntry>;
  return mode === 'photo' || mode === 'live';
}

function uniqueProducts<T extends BrowseHistoryEntry>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.productId)) continue;
    result.push(item);
    if (result.length === MAX_HISTORY_ENTRIES) break;
    seen.add(item.productId);
  }
  return result;
}

function mergeHistory(newer: ActivityHistory, earlier: ActivityHistory): ActivityHistory {
  return {
    browsed: uniqueProducts([...newer.browsed, ...earlier.browsed]),
    tried: uniqueProducts([...newer.tried, ...earlier.tried]),
  };
}

export function parseActivitySnapshot(contents: string): HistorySnapshot | null {
  try {
    const item: unknown = JSON.parse(contents);
    if (!item || typeof item !== 'object') return null;
    const { version, revision, browsed, tried, purgePrevious } = item as Partial<HistorySnapshot>;
    if (version !== 1 || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1
      || typeof purgePrevious !== 'boolean' || !Array.isArray(browsed) || !Array.isArray(tried)) return null;
    return {
      version, revision, purgePrevious,
      browsed: uniqueProducts(browsed.filter(isHistoryEntry)).map(({ productId, atMs }) => ({ productId, atMs })),
      tried: uniqueProducts(tried.filter(isTryOnEntry)).map(({ productId, atMs, mode }) => ({ productId, atMs, mode })),
    };
  } catch {
    return null;
  }
}

export function getActivityStorageFiles(accountId?: string): readonly [string, string] {
  const namespace = accountId?.replace(/[^a-zA-Z0-9-]/g, character =>
    `_${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const name = namespace === undefined ? 'irisfit-guest-activity' : `irisfit-account-${namespace}-activity`;
  return [`${name}-0.json`, `${name}-1.json`];
}

function slotFor(revision: number): Slot {
  return revision % 2 === 0 ? 0 : 1;
}

export function createActivityHistoryStore(storage: Storage, now = Date.now) {
  let state: ActivityHistoryState = { ...EMPTY_HISTORY, status: 'loading', clearing: false };
  let revision = 0;
  let staged = EMPTY_HISTORY;
  let loading: Promise<void> | undefined;
  let reading = false;
  let tail: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  function publish(next: ActivityHistoryState) {
    state = next;
    for (const listener of listeners) listener();
  }

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation);
    tail = result.catch(() => {});
    return result;
  }

  async function readHistory(): Promise<ActivityHistory> {
    const sources = await Promise.all([storage.readSlot(0), storage.readSlot(1)]);
    let latest: HistorySnapshot | null = null;
    for (const [slot, contents] of sources.entries()) {
      const snapshot = contents === null ? null : parseActivitySnapshot(contents);
      if (snapshot && slotFor(snapshot.revision) === slot && (!latest || snapshot.revision > latest.revision)) {
        latest = snapshot;
      }
    }
    if (!latest) {
      if (sources.some(contents => contents !== null)) throw new Error('Activity history could not be read');
      revision = 0;
      return EMPTY_HISTORY;
    }
    // A clear that was interrupted after its replacement was written must finish
    // removing the former snapshot before the redacted history becomes visible.
    if (latest.purgePrevious) {
      await storage.removeSlot(slotFor(latest.revision - 1));
    }
    revision = latest.revision;
    return { browsed: latest.browsed, tried: latest.tried };
  }

  async function persist(history: ActivityHistory, purgePrevious = false) {
    const nextRevision = revision + 1;
    const nextSlot = slotFor(nextRevision);
    await storage.writeSlot(nextSlot, JSON.stringify({
      version: 1, revision: nextRevision, purgePrevious, ...history,
    }));
    if (purgePrevious && revision > 0) {
      try {
        await storage.removeSlot(slotFor(revision));
      } catch (error) {
        try {
          await storage.removeSlot(nextSlot);
        } catch {
          // Leave the purge flag for retry to finish before showing any result.
          publish({ ...state, status: 'error' });
        }
        throw error;
      }
    }
    revision = nextRevision;
  }

  function load() {
    if (state.status === 'ready') return Promise.resolve();
    if (loading) return loading;
    loading = enqueue(async () => {
      reading = true;
      publish({ ...state, status: 'loading' });
      try {
        let history = await readHistory();
        while (staged !== EMPTY_HISTORY) {
          const pending = staged;
          staged = EMPTY_HISTORY;
          const next = mergeHistory(pending, history);
          try {
            await persist(next);
          } catch (error) {
            staged = mergeHistory(staged, pending);
            throw error;
          }
          history = next;
        }
        reading = false;
        publish({ ...history, clearing: false, status: 'ready' });
      } catch {
        publish({ ...state, status: 'error' });
      } finally {
        reading = false;
      }
    }).finally(() => { loading = undefined; });
    return loading;
  }

  function record(history: ActivityHistory) {
    if (reading) {
      staged = mergeHistory(history, staged);
      return;
    }
    void enqueue(async () => {
      if (state.status !== 'ready') {
        staged = mergeHistory(history, staged);
        return;
      }
      const next = mergeHistory(history, state);
      try {
        await persist(next);
        publish({ ...state, ...next });
      } catch {
        staged = mergeHistory(history, staged);
        publish({ ...state, status: 'error' });
      }
    });
  }

  function recordBrowse(productId: string) {
    const entry = { productId, atMs: now() };
    if (isHistoryEntry(entry)) record({ browsed: [entry], tried: [] });
  }

  function recordTryOn(productId: string, mode: TryOnMode) {
    const entry = { productId, atMs: now(), mode };
    if (isTryOnEntry(entry)) record({ browsed: [], tried: [entry] });
  }

  async function clear(kind: HistoryClearKind): Promise<boolean> {
    if (state.status !== 'ready' || state.clearing) return false;
    publish({ ...state, clearing: true });
    return enqueue(async () => {
      try {
        if (state.status !== 'ready') return false;
        const browsed = kind === 'tried' ? state.browsed : [];
        const tried = kind === 'browsed' ? state.tried : [];
        if (browsed.length === state.browsed.length && tried.length === state.tried.length) return true;
        await persist({ browsed, tried }, true);
        publish({ ...state, browsed, tried });
        return true;
      } catch {
        return false;
      } finally {
        publish({ ...state, clearing: false });
      }
    });
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
    recordBrowse,
    recordTryOn,
    clear,
  };
}
