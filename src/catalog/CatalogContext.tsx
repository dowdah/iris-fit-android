import {
  createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode,
} from 'react';

import { fetchCatalog } from './catalogRemote';
import { loadCachedCatalog, persistCatalogSnapshot } from './catalogStorage';
import { createCatalogSync, type CatalogRefreshResult, type CatalogSnapshot } from './catalogSync';
import { downloadAndVerifyLensTexture, pruneOrphanLensTextures, scanExistingLensTextures } from './lensTextureCache';

export type { CatalogRefreshResult, CatalogSyncStatus } from './catalogSync';

type CatalogContextValue = CatalogSnapshot & {
  refreshCatalog: (reason: 'startup' | 'manual') => Promise<CatalogRefreshResult>;
  retryLensTexture: (lensId: string) => Promise<void>;
};

// A single owner coordinates disk snapshots and in-flight texture work across screens.
const catalogSync = createCatalogSync({
  load: loadCachedCatalog,
  persist: persistCatalogSnapshot,
  fetch: fetchCatalog,
  scan: scanExistingLensTextures,
  download: downloadAndVerifyLensTexture,
  prune: pruneOrphanLensTextures,
});

const CatalogContext = createContext<CatalogContextValue | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(catalogSync.subscribe, catalogSync.getSnapshot);
  useEffect(() => { void catalogSync.start(); }, []);
  const value = useMemo(() => ({
    ...snapshot,
    refreshCatalog: catalogSync.refresh,
    retryLensTexture: catalogSync.retryLensTexture,
  }), [snapshot]);
  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogContext);
  if (!ctx) throw new Error('useCatalog must be used within a CatalogProvider');
  return ctx;
}
