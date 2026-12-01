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
import { createCatalogPersistenceQueue, loadCachedCatalog } from './catalogStorage';
import {
  downloadAndVerifyLensTexture,
  getLensCacheKey,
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

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [lensStates, setLensStates] = useState<Readonly<Record<string, LensTextureState>>>({});
  const [syncStatus, setSyncStatus] = useState<CatalogSyncStatus>('bootstrapping');
  const [hydrated, setHydrated] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeCatalogRef = useRef<CatalogData | null>(null);
  const etagRef = useRef<string | null>(null);
  const syncTokenRef = useRef(0);
  const inFlightRefreshRef = useRef<Promise<CatalogRefreshResult> | null>(null);
  const mountedRef = useRef(true);
  const persistenceQueue = useMemo(() => createCatalogPersistenceQueue(), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      syncTokenRef.current += 1;
    };
  }, []);

  const syncMissingLenses = useCallback(
    async (nextCatalog: CatalogData, initialStates: Record<string, LensTextureState>, token: number) => {
      const pending = nextCatalog.lenses.filter((lens) => initialStates[lens.id]?.status !== 'ready');
      if (pending.length === 0) {
        pruneOrphanLensTextures(nextCatalog.lenses);
        return;
      }

      if (mountedRef.current && syncTokenRef.current === token) {
        setLensStates((prev) => {
          const updated = { ...prev };
          for (const lens of pending) {
            updated[lens.id] = {
              status: 'downloading',
              uri: prev[lens.id]?.uri ?? null,
              cacheKey: getLensCacheKey(lens),
            };
          }
          return updated;
        });
      }

      let cursor = 0;
      const workerCount = Math.min(LENS_DOWNLOAD_CONCURRENCY, pending.length);
      async function worker() {
        while (cursor < pending.length) {
          const lens = pending[cursor++];
          if (!lens || !mountedRef.current || syncTokenRef.current !== token) return;
          const result = await downloadAndVerifyLensTexture(lens);
          if (!mountedRef.current || syncTokenRef.current !== token) return;
          setLensStates((prev) => ({
            ...prev,
            [lens.id]: result,
          }));
        }
      }

      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (mountedRef.current && syncTokenRef.current === token) {
        pruneOrphanLensTextures(nextCatalog.lenses);
      }
    },
    [],
  );

  const applyCatalog = useCallback(
    async (nextCatalog: CatalogData) => {
      const token = ++syncTokenRef.current;
      activeCatalogRef.current = nextCatalog;
      const scanned = await scanExistingLensTextures(nextCatalog.lenses);
      if (!mountedRef.current || syncTokenRef.current !== token) return;
      setCatalog(nextCatalog);
      setLensStates(scanned);
      void syncMissingLenses(nextCatalog, scanned, token);
    },
    [syncMissingLenses],
  );

  const refreshCatalog = useCallback(
    async (_reason: 'startup' | 'manual'): Promise<CatalogRefreshResult> => {
      if (inFlightRefreshRef.current) {
        return inFlightRefreshRef.current;
      }

      const task = (async (): Promise<CatalogRefreshResult> => {
        if (mountedRef.current) {
          setRefreshing(true);
          setSyncStatus(activeCatalogRef.current ? 'syncing' : 'bootstrapping');
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), CATALOG_FETCH_TIMEOUT_MS);

        try {
          const headers: Record<string, string> = {
            Accept: 'application/json',
          };
          if (etagRef.current && activeCatalogRef.current) {
            headers['If-None-Match'] = etagRef.current;
          }

          const response = await fetch(REMOTE_CATALOG_URL, {
            method: 'GET',
            headers,
            cache: 'no-cache',
            signal: controller.signal,
          });

          if (response.status === 304 && activeCatalogRef.current) {
            persistenceQueue.enqueue({
              etag: etagRef.current,
              fetchedAtMs: Date.now(),
              catalog: activeCatalogRef.current,
            });
            const currentCatalog = activeCatalogRef.current;
            const scanned = await scanExistingLensTextures(currentCatalog.lenses);
            if (mountedRef.current) {
              const token = ++syncTokenRef.current;
              setLensStates(scanned);
              setSyncStatus('ready');
              setErrorMessage(null);
              void syncMissingLenses(currentCatalog, scanned, token);
            }
            return { ok: true, updated: false, notModified: true, errorMessage: null };
          }

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }

          const rawJson: unknown = await response.json();
          const parsed = parseRemoteCatalog(rawJson);
          if (!parsed) {
            throw new Error('云端商品目录格式校验失败');
          }

          const nextEtag = response.headers.get('etag');
          etagRef.current = nextEtag && nextEtag.trim().length > 0 ? nextEtag.trim() : null;
          persistenceQueue.enqueue({
            etag: etagRef.current,
            fetchedAtMs: Date.now(),
            catalog: parsed,
          });

          await applyCatalog(parsed);
          if (mountedRef.current) {
            setSyncStatus('ready');
            setErrorMessage(null);
          }
          return { ok: true, updated: true, notModified: false, errorMessage: null };
        } catch (err) {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          const msg = isAbort
            ? '连接云端商品目录超时，请检查网络后重试。'
            : '无法更新云端商品目录，请检查网络后重试。';
          if (mountedRef.current) {
            setErrorMessage(msg);
            setSyncStatus(activeCatalogRef.current ? 'offline-cached' : 'error');
          }
          return { ok: false, updated: false, notModified: false, errorMessage: msg };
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
    [applyCatalog, persistenceQueue, syncMissingLenses],
  );

  useEffect(() => {
    let active = true;

    void (async () => {
      const cached = await loadCachedCatalog();
      if (!active || !mountedRef.current) return;

      if (cached) {
        etagRef.current = cached.etag;
        await applyCatalog(cached.catalog);
        if (!active || !mountedRef.current) return;
        setSyncStatus('syncing');
      }
      setHydrated(true);
      void refreshCatalog('startup');
    })();

    return () => {
      active = false;
    };
  }, [applyCatalog, refreshCatalog]);

  const retryLensTexture = useCallback(async (lensId: string) => {
    const current = activeCatalogRef.current;
    if (!current) return;
    const lens = current.lenses.find((item) => item.id === lensId);
    if (!lens) return;
    const token = syncTokenRef.current;
    setLensStates((prev) => ({
      ...prev,
      [lens.id]: {
        status: 'downloading',
        uri: prev[lens.id]?.uri ?? null,
        cacheKey: getLensCacheKey(lens),
      },
    }));
    const result = await downloadAndVerifyLensTexture(lens);
    if (!mountedRef.current || syncTokenRef.current !== token) return;
    setLensStates((prev) => ({
      ...prev,
      [lens.id]: result,
    }));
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
