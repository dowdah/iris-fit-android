import { File, Paths } from 'expo-file-system';

import type { Product } from '../types/catalog';
import {
  type CartItemRecord,
  parsePersistedCart,
  serializeCart,
} from './cartLogic';

const CART_FILE_NAME = 'irisfit-cart.json';
const CART_TEMP_FILE_NAME = 'irisfit-cart.json.tmp';

export async function loadPersistedCart(
  catalogById: Readonly<Record<string, Product>>,
): Promise<CartItemRecord[]> {
  try {
    const file = new File(Paths.document, CART_FILE_NAME);
    if (!file.exists) return [];
    const raw = await file.text();
    return parsePersistedCart(raw, catalogById);
  } catch {
    return [];
  }
}

async function writeCartSnapshot(items: readonly CartItemRecord[]): Promise<void> {
  const tmpFile = new File(Paths.document, CART_TEMP_FILE_NAME);
  const targetFile = new File(Paths.document, CART_FILE_NAME);
  try {
    await tmpFile.write(serializeCart(items));
    await tmpFile.move(targetFile, { overwrite: true });
  } catch {
    try {
      const staleTmp = new File(Paths.document, CART_TEMP_FILE_NAME);
      if (staleTmp.exists) staleTmp.delete();
    } catch {
      // Best-effort cleanup of incomplete temporary file.
    }
  }
}

export type CartPersistenceQueue = {
  enqueue: (items: readonly CartItemRecord[]) => void;
};

export function createCartPersistenceQueue(): CartPersistenceQueue {
  let latestSnapshot: CartItemRecord[] | null = null;
  let flushing = false;

  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      while (latestSnapshot !== null) {
        const snapshot = latestSnapshot;
        latestSnapshot = null;
        await writeCartSnapshot(snapshot);
      }
    } finally {
      flushing = false;
      if (latestSnapshot !== null) {
        void flush();
      }
    }
  }

  return {
    enqueue(items: readonly CartItemRecord[]) {
      latestSnapshot = items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      }));
      if (!flushing) {
        void flush();
      }
    },
  };
}
