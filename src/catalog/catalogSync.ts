import { buildLensMap, buildProductMap } from '../data/catalog';
import type { CachedCatalogEnvelope, CatalogData, LensTexture, Product } from '../types/catalog';
import { parseRemoteCatalog } from './catalogParser';
import { pendingLensTexture, type LensTextureState } from './lensTextureState';

export type CatalogSyncStatus = 'bootstrapping' | 'syncing' | 'ready' | 'offline-cached' | 'error';

export type CatalogRefreshResult = {
  ok: boolean;
  updated: boolean;
  notModified: boolean;
  errorMessage: string | null;
};

type LensStates = Readonly<Record<string, LensTextureState>>;

export type CatalogSnapshot = {
  catalog: CatalogData | null;
  productsById: Readonly<Record<string, Product>>;
  lensesById: Readonly<Record<string, LensTexture>>;
  lensStates: LensStates;
  syncStatus: CatalogSyncStatus;
  hydrated: boolean;
  refreshing: boolean;
  errorMessage: string | null;
};

type CatalogSyncDependencies = {
  load: () => Promise<CachedCatalogEnvelope | null>;
  persist: (envelope: Omit<CachedCatalogEnvelope, 'endpoint'>) => Promise<void>;
  fetch: (etag: string | null) => Promise<{ status: 304 } | { status: 200; data: unknown; etag: string | null }>;
  scan: (lenses: readonly LensTexture[]) => Promise<LensStates>;
  download: (lens: LensTexture) => Promise<LensTextureState>;
  prune: (lenses: readonly LensTexture[], activeDigests: Iterable<string>) => void;
};

const LENS_DOWNLOAD_CONCURRENCY = 3;

export function createCatalogSync(dependencies: CatalogSyncDependencies) {
  let snapshot: CatalogSnapshot = {
    catalog: null, productsById: {}, lensesById: {}, lensStates: {}, syncStatus: 'bootstrapping',
    hydrated: false, refreshing: false, errorMessage: null,
  };
  let etag: string | null = null;
  let hydration: Promise<void> | null = null;
  let initialRefresh: Promise<CatalogRefreshResult> | null = null;
  let inFlightRefresh: Promise<CatalogRefreshResult> | null = null;
  const downloads = new Map<string, Promise<LensTextureState>>();
  const listeners = new Set<() => void>();

  function publish(patch: Partial<CatalogSnapshot>) {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  }

  function install(catalog: CatalogData, lensStates: LensStates, nextEtag: string | null) {
    etag = nextEtag;
    publish({
      catalog, lensStates, productsById: buildProductMap(catalog.products), lensesById: buildLensMap(catalog.lenses),
    });
  }

  function hydrate() {
    hydration ??= (async () => {
      const cached = await dependencies.load();
      if (cached) install(cached.catalog, await dependencies.scan(cached.catalog.lenses), cached.etag);
      publish({ hydrated: true });
    })();
    return hydration;
  }

  function prepareTexture(lens: LensTexture) {
    const active = downloads.get(lens.sha256);
    if (active) return active;
    const task = dependencies.download(lens).catch(() => pendingLensTexture(lens, 'error', 'download-failed'))
      .finally(() => downloads.delete(lens.sha256));
    downloads.set(lens.sha256, task);
    return task;
  }

  function prune(lenses: readonly LensTexture[]) {
    dependencies.prune(lenses, downloads.keys());
  }

  function showProgress(catalog: CatalogData, lens: LensTexture, state: LensTextureState) {
    if (snapshot.catalog !== catalog) return;
    publish({ lensStates: { ...snapshot.lensStates, [lens.id]: state } });
  }

  async function prepareMissingLenses(catalog: CatalogData, scanned: LensStates, isActive: boolean) {
    const states = { ...scanned };
    const pending = catalog.lenses.filter(lens => states[lens.id]?.status !== 'ready');
    if (isActive && pending.length) {
      const loading = { ...scanned };
      for (const lens of pending) loading[lens.id] = pendingLensTexture(lens, 'downloading');
      publish({ lensStates: loading });
    }

    let cursor = 0;
    async function worker() {
      while (cursor < pending.length) {
        const lens = pending[cursor++];
        const state = await prepareTexture(lens);
        states[lens.id] = state;
        if (isActive) showProgress(catalog, lens, state);
      }
    }
    await Promise.all(Array.from({ length: Math.min(LENS_DOWNLOAD_CONCURRENCY, pending.length) }, worker));
    return states;
  }

  async function runRefresh(): Promise<CatalogRefreshResult> {
    let failureMessage: string | null = null;
    let stagedUpdate = false;
    try {
      await hydrate();
      const previous = snapshot.catalog;
      publish({ refreshing: true, syncStatus: previous ? 'syncing' : 'bootstrapping' });
      const response = await dependencies.fetch(etag);
      if (response.status === 304) {
        if (!previous) throw new Error('Missing catalog for HTTP 304');
        const beforeScan = snapshot.lensStates;
        const scanned = { ...await dependencies.scan(previous.lenses) };
        for (const lens of previous.lenses) {
          const current = snapshot.lensStates[lens.id];
          if (current?.status === 'ready' && current !== beforeScan[lens.id]) scanned[lens.id] = current;
        }
        publish({ lensStates: scanned, syncStatus: 'ready', errorMessage: null });
        await prepareMissingLenses(previous, scanned, true);
        prune(previous.lenses);
        return { ok: true, updated: false, notModified: true, errorMessage: null };
      }

      const parsed = parseRemoteCatalog(response.data);
      if (!parsed) throw new Error('Invalid cloud catalog');
      let states = await dependencies.scan(parsed.lenses);
      if (previous) {
        stagedUpdate = true;
        states = await prepareMissingLenses(parsed, states, false);
        if (parsed.lenses.some(lens => states[lens.id]?.status !== 'ready')) {
          failureMessage = '新版试戴纹理下载失败，已保留本机目录。请稍后重试。';
          throw new Error('Incomplete lens update');
        }
      }

      failureMessage = '无法将商品目录保存到本机，请稍后重试。';
      await dependencies.persist({ etag: response.etag, fetchedAtMs: Date.now(), catalog: parsed });
      install(parsed, states, response.etag);
      publish({ syncStatus: 'ready', errorMessage: null });
      if (!previous) await prepareMissingLenses(parsed, states, true);
      prune(parsed.lenses);
      return { ok: true, updated: true, notModified: false, errorMessage: null };
    } catch (error) {
      const catalog = snapshot.catalog;
      if (stagedUpdate && catalog) prune(catalog.lenses);
      const errorMessage = failureMessage ?? (error instanceof Error && error.name === 'AbortError'
        ? '连接云端商品目录超时，请检查网络后重试。'
        : '无法更新云端商品目录，请检查网络后重试。');
      publish({ errorMessage, syncStatus: catalog ? 'offline-cached' : 'error' });
      return { ok: false, updated: false, notModified: false, errorMessage };
    }
  }

  function refresh() {
    inFlightRefresh ??= runRefresh().finally(() => {
      inFlightRefresh = null;
      publish({ refreshing: false, hydrated: true });
    });
    return inFlightRefresh;
  }

  async function retryLensTexture(lensId: string) {
    const catalog = snapshot.catalog;
    const lens = catalog?.lenses.find(item => item.id === lensId);
    if (!catalog || !lens || snapshot.lensStates[lensId]?.status === 'ready') return;
    showProgress(catalog, lens, pendingLensTexture(lens, 'downloading'));
    const state = await prepareTexture(lens);
    if (snapshot.catalog === catalog) showProgress(catalog, lens, state);
    else if (!inFlightRefresh && snapshot.catalog) prune(snapshot.catalog.lenses);
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start: () => initialRefresh ??= refresh(),
    refresh,
    retryLensTexture,
  };
}
