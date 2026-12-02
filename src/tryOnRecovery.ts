import { File, Paths } from 'expo-file-system';

import { loadCachedCatalogSync } from './catalog/catalogStorage';
import { buildProductMap, getProductById } from './data/catalog';
import { parsePendingTryOnContext, type PendingTryOnContext } from './tryOn/photoRecovery';

export type { PendingTryOnContext } from './tryOn/photoRecovery';

const PENDING_TRY_ON_FILE = 'pending-try-on.json';

export function savePendingTryOnContext(context: PendingTryOnContext): void {
  try {
    const file = new File(Paths.cache, PENDING_TRY_ON_FILE);
    file.writeSync(JSON.stringify(context));
  } catch {
    clearPendingTryOnContext();
    // Cache persistence is best-effort for Activity recreation recovery.
  }
}

export function clearPendingTryOnContext(): void {
  try {
    const file = new File(Paths.cache, PENDING_TRY_ON_FILE);
    if (file.exists) file.delete();
  } catch {
    // Ignore cleanup errors on temporary cache markers.
  }
}

export function consumePendingTryOnContext(): PendingTryOnContext | null {
  try {
    const file = new File(Paths.cache, PENDING_TRY_ON_FILE);
    if (!file.exists) return null;
    const cached = loadCachedCatalogSync();
    if (!cached) return null;
    const productsById = buildProductMap(cached.catalog.products);
    return parsePendingTryOnContext(
      JSON.parse(file.textSync()),
      id => !!getProductById(productsById, id),
    );
  } catch {
    return null;
  } finally {
    clearPendingTryOnContext();
  }
}
