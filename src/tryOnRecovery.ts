import { File, Paths } from 'expo-file-system';

import { getDefaultProductForLens, getProductById, isLensId } from './data/catalog';
import type { LensId } from './types/catalog';

const PENDING_TRY_ON_FILE = 'pending-try-on.json';

export type PendingTryOnContext = {
  productId: string;
  lensId: LensId;
};

export async function savePendingTryOnContext(context: PendingTryOnContext): Promise<void> {
  try {
    const file = new File(Paths.cache, PENDING_TRY_ON_FILE);
    await file.write(JSON.stringify(context));
  } catch {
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

export async function consumePendingTryOnContext(): Promise<PendingTryOnContext> {
  const fallbackLens: LensId = 'gray';
  const fallbackProduct = getDefaultProductForLens(fallbackLens);
  const file = new File(Paths.cache, PENDING_TRY_ON_FILE);

  try {
    if (!file.exists) {
      return { productId: fallbackProduct.id, lensId: fallbackLens };
    }
    const raw = await file.text();
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      const lensId: LensId = isLensId(record.lensId) ? record.lensId : fallbackLens;
      const candidateProduct =
        typeof record.productId === 'string' ? getProductById(record.productId) : undefined;
      const product =
        candidateProduct && candidateProduct.lensId === lensId
          ? candidateProduct
          : getDefaultProductForLens(lensId);
      return { productId: product.id, lensId };
    }
  } catch {
    // Fall back to default lens context when the marker is missing or malformed.
  } finally {
    clearPendingTryOnContext();
  }

  return { productId: fallbackProduct.id, lensId: fallbackLens };
}
