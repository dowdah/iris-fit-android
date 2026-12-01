import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { buildLensMap, buildProductMap } from '../data/catalog';
import type { CatalogData, LensTexture, Product } from '../types/catalog';
import { CATALOG_FETCH_TIMEOUT_MS, REMOTE_CATALOG_URL } from './catalogConfig';
import { parseRemoteCatalog } from './catalogParser';
import { loadCachedCatalog, persistCatalogSnapshot } from './catalogStorage';
import {
  downloadAndVerifyLensTexture,
  pendingLensTexture,
  pruneOrphanLensTextures,
  scanExistingLensTextures,
  type LensTextureState,
} from './lensTextureCache';

export type CatalogSyncStatus =
  | 'bootstrapping'
  | 'syncing'
  | 'ready'
  | 'offline-cached'
  | 'error';

export type CatalogRefreshResult = {
  ok: boolean;
  updated: boolean;
  notModified: boolean;
  errorMessage: string | null;
};

type CatalogContextValue = {
  catalog: CatalogData | null;
  productsById: Readonly<Record<string, Product>>;
  lensesById: Readonly<Record<string, LensTexture>>;
  lensStates: Readonly<Record<string, LensTextureState>>;
  syncStatus: CatalogSyncStatus;
  hydrated: boolean;
  refreshing: boolean;
  errorMessage: string | null;
  refreshCatalog: (reason: 'startup' | 'manual') => Promise<CatalogRefreshResult>;
  retryLensTexture: (lensId: string) => Promise<void>;
};

const CatalogContext = createContext<CatalogContextValue | null>(null);

const LENS_DOWNLOAD_CONCURRENCY = 3;

async function prepareMissingLenses(
  catalog: CatalogData,
  scanned: Record<string, LensTextureState>,
  onProgress?: (lensId: string, state: LensTextureState) => void,
): Promise<Record<string, LensTextureState>> {
  const states = { ...scanned };
  const pending = catalog.lenses.filter((lens) => states[lens.id]?.status !== 'ready');
  for (const lens of pending) {
    onProgress?.(lens.id, pendingLensTexture(lens, 'downloading'));
  }

  let cursor = 0;
  async function worker() {
    while (cursor < pending.length) {
      const lens = pending[cursor++];
      if (!lens) return;
      const state = await downloadAndVerifyLensTexture(lens);
      states[lens.id] = state;
      onProgress?.(lens.id, state);
    }
  }

  await Promise.all(Array.from(
    { length: Math.min(LENS_DOWNLOAD_CONCURRENCY, pending.length) },
    () => worker(),
  ));
  return states;
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [lensStates, setLensStates] = useState<Readonly<Record<string, LensTextureState>>>({});
  const [syncStatus, setSyncStatus] = useState<CatalogSyncStatus>('bootstrapping');
  const [hydrated, setHydrated] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeCatalogRef = useRef<CatalogData | null>(null);
  const etagRef = useRef<string | null>(null);
  const inFlightRefreshRef = useRef<Promise<CatalogRefreshResult> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const showCatalog = useCallback((
    nextCatalog: CatalogData,
    states: Record<string, LensTextureState>,
    etag: string | null,
  ) => {
    activeCatalogRef.current = nextCatalog;
    etagRef.current = etag;
    setCatalog(nextCatalog);
    setLensStates(states);
  }, []);

  const refreshCatalog = useCallback(
    async (_reason: 'startup' | 'manual'): Promise<CatalogRefreshResult> => {
      if (inFlightRefreshRef.current) return inFlightRefreshRef.current;

      const task = (async (): Promise<CatalogRefreshResult> => {
        const previousCatalog = activeCatalogRef.current;
        if (mountedRef.current) {
          setRefreshing(true);
          setSyncStatus(previousCatalog ? 'syncing' : 'bootstrapping');
        }

        function showLensProgress(lensId: string, state: LensTextureState) {
          if (mountedRef.current) {
            setLensStates((prev) => ({ ...prev, [lensId]: state }));
          }
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), CATALOG_FETCH_TIMEOUT_MS);
        let failureMessage: string | null = null;
        let stagedUpdate = false;

        try {
          const headers: Record<string, string> = { Accept: 'application/json' };
          if (etagRef.current && previousCatalog) headers['If-None-Match'] = etagRef.current;

          const response = await fetch(REMOTE_CATALOG_URL, {
            method: 'GET',
            headers,
            cache: 'no-cache',
            signal: controller.signal,
          });

          if (response.status === 304 && previousCatalog) {
            clearTimeout(timeout);
            const scanned = await scanExistingLensTextures(previousCatalog.lenses);
            if (mountedRef.current) {
              setLensStates(scanned);
              setSyncStatus('ready');
              setErrorMessage(null);
              await prepareMissingLenses(previousCatalog, scanned, showLensProgress);
              if (mountedRef.current) pruneOrphanLensTextures(previousCatalog.lenses);
            }
            return { ok: true, updated: false, notModified: true, errorMessage: null };
          }
          if (!response.ok) throw new Error(`HTTP ${response.status}`);

          const parsed = parseRemoteCatalog(await response.json());
          if (!parsed) throw new Error('Invalid cloud catalog');
          clearTimeout(timeout);

          let states = await scanExistingLensTextures(parsed.lenses);
          if (previousCatalog) {
            // Keep serving the last snapshot while its possible replacement is prepared.
            stagedUpdate = true;
            states = await prepareMissingLenses(parsed, states);
            if (parsed.lenses.some((lens) => states[lens.id]?.status !== 'ready')) {
              failureMessage = '新版试戴纹理下载失败，已保留本机目录。请稍后重试。';
              throw new Error('Incomplete lens update');
            }
          }
          if (!mountedRef.current) {
            return { ok: false, updated: false, notModified: false, errorMessage: null };
          }

          const etag = response.headers.get('etag')?.trim() || null;
          failureMessage = '无法将商品目录保存到本机，请稍后重试。';
          await persistCatalogSnapshot({ etag, fetchedAtMs: Date.now(), catalog: parsed });
          if (mountedRef.current) {
            showCatalog(parsed, states, etag);
            setSyncStatus('ready');
            setErrorMessage(null);
            if (!previousCatalog) await prepareMissingLenses(parsed, states, showLensProgress);
            if (mountedRef.current) pruneOrphanLensTextures(parsed.lenses);
          }
          return { ok: true, updated: true, notModified: false, errorMessage: null };
        } catch (err) {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          const message = failureMessage ?? (isAbort
            ? '连接云端商品目录超时，请检查网络后重试。'
            : '无法更新云端商品目录，请检查网络后重试。');
          if (mountedRef.current) {
            if (stagedUpdate && previousCatalog) pruneOrphanLensTextures(previousCatalog.lenses);
            setErrorMessage(message);
            setSyncStatus(previousCatalog ? 'offline-cached' : 'error');
          }
          return { ok: false, updated: false, notModified: false, errorMessage: message };
        } finally {
          clearTimeout(timeout);
          inFlightRefreshRef.current = null;
          if (mountedRef.current) {
            setRefreshing(false);
            setHydrated(true);
          }
        }
      })();

      inFlightRefreshRef.current = task;
      return task;
    },
    [showCatalog],
  );

  useEffect(() => {
    let active = true;

    void (async () => {
      const cached = await loadCachedCatalog();
      if (!active) return;

      if (cached) {
        const scanned = await scanExistingLensTextures(cached.catalog.lenses);
        if (!active) return;
        showCatalog(cached.catalog, scanned, cached.etag);
      }
      setHydrated(true);
      void refreshCatalog('startup');
    })();

    return () => {
      active = false;
    };
  }, [refreshCatalog, showCatalog]);

  const retryLensTexture = useCallback(async (lensId: string) => {
    const current = activeCatalogRef.current;
    const lens = current?.lenses.find((item) => item.id === lensId);
    if (!lens) return;
    setLensStates((prev) => ({
      ...prev,
      [lens.id]: pendingLensTexture(lens, 'downloading'),
    }));
    const state = await downloadAndVerifyLensTexture(lens);
    if (!mountedRef.current || activeCatalogRef.current !== current) return;
    setLensStates((prev) => ({ ...prev, [lens.id]: state }));
  }, []);

  const productsById = useMemo(
    () => (catalog ? buildProductMap(catalog.products) : {}),
    [catalog],
  );
  const lensesById = useMemo(
    () => (catalog ? buildLensMap(catalog.lenses) : {}),
    [catalog],
  );

  const value = useMemo<CatalogContextValue>(
    () => ({
      catalog,
      productsById,
      lensesById,
      lensStates,
      syncStatus,
      hydrated,
      refreshing,
      errorMessage,
      refreshCatalog,
      retryLensTexture,
    }),
    [
      catalog,
      productsById,
      lensesById,
      lensStates,
      syncStatus,
      hydrated,
      refreshing,
      errorMessage,
      refreshCatalog,
      retryLensTexture,
    ],
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogContext);
  if (!ctx) {
    throw new Error('useCatalog must be used within a CatalogProvider');
  }
  return ctx;
}
