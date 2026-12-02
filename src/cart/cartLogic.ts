import { MAX_ITEM_QUANTITY } from '../commerceRules';
import type { Product } from '../types/catalog';

export const CART_STORAGE_VERSION = 1;

export type CartItemRecord = {
  productId: string;
  quantity: number;
};

export type PersistedCart = {
  version: typeof CART_STORAGE_VERSION;
  items: CartItemRecord[];
};

export type CartLineItem = {
  product: Product;
  quantity: number;
  subtotalCents: number;
};

export type CartUnavailableItem = {
  productId: string;
  quantity: number;
};

export type CartSummary = {
  lines: CartLineItem[];
  unavailableItems: CartUnavailableItem[];
  totalQuantity: number;
  totalCents: number;
};

export function clampQuantity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const floored = Math.floor(value);
  if (floored <= 0) return 0;
  return Math.min(floored, MAX_ITEM_QUANTITY);
}

function hasCatalogProduct(
  catalogById: Readonly<Record<string, Product>>,
  productId: string,
): boolean {
  return Object.prototype.hasOwnProperty.call(catalogById, productId);
}

export function getCartQuantity(items: readonly CartItemRecord[], productId: string): number {
  return items.find((item) => item.productId === productId)?.quantity ?? 0;
}

export function tryAddCartItem(
  items: readonly CartItemRecord[],
  productId: string,
  catalogById: Readonly<Record<string, Product>>,
): { status: 'added'; items: CartItemRecord[] } | { status: 'limit' | 'unavailable' } {
  if (!hasCatalogProduct(catalogById, productId)) return { status: 'unavailable' };
  if (getCartQuantity(items, productId) >= MAX_ITEM_QUANTITY) return { status: 'limit' };
  return { status: 'added', items: addCartItem(items, productId, catalogById) };
}

export function addCartItem(
  items: readonly CartItemRecord[],
  productId: string,
  catalogById: Readonly<Record<string, Product>>,
  delta = 1,
): CartItemRecord[] {
  if (!hasCatalogProduct(catalogById, productId)) return [...items];
  if (!Number.isFinite(delta) || delta <= 0) return [...items];

  const step = Math.floor(delta);
  if (step <= 0) return [...items];

  const index = items.findIndex((item) => item.productId === productId);
  if (index < 0) {
    return [...items, { productId, quantity: clampQuantity(step) }];
  }

  return items.map((item, idx) =>
    idx === index
      ? { productId: item.productId, quantity: clampQuantity(item.quantity + step) }
      : item,
  );
}

export function setCartItemQuantity(
  items: readonly CartItemRecord[],
  productId: string,
  quantity: number,
  catalogById: Readonly<Record<string, Product>>,
): CartItemRecord[] {
  if (!hasCatalogProduct(catalogById, productId)) return [...items];
  const nextQuantity = clampQuantity(quantity);
  if (nextQuantity <= 0) {
    return removeCartItem(items, productId);
  }

  const exists = items.some((item) => item.productId === productId);
  if (!exists) {
    return [...items, { productId, quantity: nextQuantity }];
  }

  return items.map((item) =>
    item.productId === productId ? { productId, quantity: nextQuantity } : item,
  );
}

export function removeCartItem(
  items: readonly CartItemRecord[],
  productId: string,
): CartItemRecord[] {
  return items.filter((item) => item.productId !== productId);
}

export function clearCartItems(): CartItemRecord[] {
  return [];
}

export function summarizeCart(
  items: readonly CartItemRecord[],
  catalogById: Readonly<Record<string, Product>>,
): CartSummary {
  const lines: CartLineItem[] = [];
  const unavailableItems: CartUnavailableItem[] = [];
  let totalQuantity = 0;
  let totalCents = 0;

  for (const item of items) {
    const quantity = clampQuantity(item.quantity);
    if (quantity <= 0) continue;

    if (!hasCatalogProduct(catalogById, item.productId)) {
      unavailableItems.push({ productId: item.productId, quantity });
      continue;
    }

    const product = catalogById[item.productId];
    const subtotalCents = product.priceCents * quantity;
    lines.push({ product, quantity, subtotalCents });
    totalQuantity += quantity;
    totalCents += subtotalCents;
  }

  return { lines, unavailableItems, totalQuantity, totalCents };
}

export function serializeCart(items: readonly CartItemRecord[]): string {
  const payload: PersistedCart = {
    version: CART_STORAGE_VERSION,
    items: items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    })),
  };
  return JSON.stringify(payload);
}

export function parsePersistedCart(raw: string): CartItemRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (typeof parsed !== 'object' || parsed === null) return [];
  const record = parsed as Record<string, unknown>;
  if (record.version !== CART_STORAGE_VERSION || !Array.isArray(record.items)) {
    return [];
  }

  const merged = new Map<string, number>();
  for (const entry of record.items) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.productId !== 'string' || item.productId.trim().length === 0) continue;
    if (typeof item.quantity !== 'number' || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      continue;
    }

    const productId = item.productId.trim();
    const previous = merged.get(productId) ?? 0;
    merged.set(productId, clampQuantity(previous + item.quantity));
  }

  return Array.from(merged.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}
