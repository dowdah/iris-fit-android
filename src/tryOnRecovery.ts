import { File, Paths } from 'expo-file-system';

import { loadCachedCatalogSync } from './catalog/catalogStorage';
import { buildProductMap, getProductById } from './data/catalog';

const PENDING_TRY_ON_FILE = 'pending-try-on.json';

export type PendingTryOnContext = {
  productId: string;
  source: 'detail' | 'cart';
};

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
    const parsed: unknown = JSON.parse(file.textSync());
    if (typeof parsed !== 'object' || parsed === null) return null;

    const { productId, source } = parsed as Record<string, unknown>;
    if (typeof productId !== 'string') return null;

    const cached = loadCachedCatalogSync();
    if (!cached) return null;
    const productsById = buildProductMap(cached.catalog.products);
    if (!getProductById(productsById, productId)) return null;

    if (source === 'detail' || source === 'cart') {
      return { productId, source };
    }
  } catch {
    // A malformed or unreadable marker cannot identify the selected product.
  } finally {
    clearPendingTryOnContext();
  }

  return null;
}
