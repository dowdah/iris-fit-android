import { MAX_ITEM_QUANTITY } from '../commerceRules';
import type { Product, ProductVariant } from '../types/catalog';

export const CART_STORAGE_VERSION = 1;

export type CartItemRecord = {
  productId: string;
  variantId?: string;
  quantity: number;
};

export type PersistedCart = {
  version: typeof CART_STORAGE_VERSION;
  items: CartItemRecord[];
};

export type CartLineItem = {
  product: Product;
  variant?: ProductVariant;
  variantId?: string;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
};

export type CartUnavailableItem = CartItemRecord;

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

export function cartItemKey(productId: string, variantId?: string): string {
  return JSON.stringify([productId, variantId ?? null]);
}

export function isCartVariantId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && /^[a-z0-9-]+$/u.test(value);
}

function findProduct(catalogById: Readonly<Record<string, Product>>, productId: string): Product | undefined {
  return Object.prototype.hasOwnProperty.call(catalogById, productId) ? catalogById[productId] : undefined;
}

function findOfferedVariant(product: Product, variantId: string): ProductVariant | undefined {
  return product.variants?.find((option) => option.id === variantId && option.available !== false);
}

function canBuy(product: Product | undefined, variantId: string | undefined, allowExistingBase: boolean): boolean {
  if (!product) return false;
  if (variantId === undefined) return !product.variants?.length || allowExistingBase;
  return findOfferedVariant(product, variantId) !== undefined;
}

export function getCartQuantity(items: readonly CartItemRecord[], productId: string, variantId?: string): number {
  return items.find((item) => item.productId === productId && item.variantId === variantId)?.quantity ?? 0;
}

function writeCartQuantity(
  items: readonly CartItemRecord[],
  productId: string,
  variantId: string | undefined,
  quantity: number,
): CartItemRecord[] {
  const index = items.findIndex((item) => item.productId === productId && item.variantId === variantId);
  if (index < 0) {
    const item = variantId === undefined ? { productId, quantity } : { productId, variantId, quantity };
    return [...items, item];
  }
  return items.map((item, idx) => idx === index && item.quantity !== quantity ? { ...item, quantity } : item);
}

export function tryAddCartItem(
  items: readonly CartItemRecord[],
  productId: string,
  catalogById: Readonly<Record<string, Product>>,
  variantId?: string,
  allowExistingBase = false,
): { status: 'added'; items: CartItemRecord[] } | { status: 'limit' | 'unavailable' } {
  const quantity = getCartQuantity(items, productId, variantId);
  const product = findProduct(catalogById, productId);
  if (!canBuy(product, variantId, allowExistingBase && quantity > 0)) return { status: 'unavailable' };
  if (quantity >= MAX_ITEM_QUANTITY) return { status: 'limit' };
  return { status: 'added', items: writeCartQuantity(items, productId, variantId, quantity + 1) };
}

export function addCartItem(
  items: readonly CartItemRecord[],
  productId: string,
  catalogById: Readonly<Record<string, Product>>,
  delta = 1,
  variantId?: string,
): CartItemRecord[] {
  const step = clampQuantity(delta);
  if (!step || !canBuy(findProduct(catalogById, productId), variantId, false)) return [...items];
  const quantity = clampQuantity(getCartQuantity(items, productId, variantId) + step);
  return writeCartQuantity(items, productId, variantId, quantity);
}

export function setCartItemQuantity(
  items: readonly CartItemRecord[],
  productId: string,
  quantity: number,
  catalogById: Readonly<Record<string, Product>>,
  variantId?: string,
): CartItemRecord[] {
  const nextQuantity = clampQuantity(quantity);
  if (nextQuantity <= 0) return removeCartItem(items, productId, variantId);
  const existing = getCartQuantity(items, productId, variantId) > 0;
  if (!canBuy(findProduct(catalogById, productId), variantId, existing)) return [...items];
  return writeCartQuantity(items, productId, variantId, nextQuantity);
}

export function removeCartItem(
  items: readonly CartItemRecord[],
  productId: string,
  variantId?: string,
): CartItemRecord[] {
  return items.filter((item) => item.productId !== productId || item.variantId !== variantId);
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

    const { productId, variantId } = item;
    const product = findProduct(catalogById, productId);
    const variant = product && variantId !== undefined ? findOfferedVariant(product, variantId) : undefined;
    if (!product || (variantId !== undefined && !variant)) {
      unavailableItems.push({ ...item, quantity });
      continue;
    }

    const unitPriceCents = variant?.priceCents ?? product.priceCents;
    const subtotalCents = unitPriceCents * quantity;
    lines.push({
      product, quantity, unitPriceCents, subtotalCents,
      ...(variant ? { variant, variantId: variant.id } : {}),
    });
    totalQuantity += quantity;
    totalCents += subtotalCents;
  }

  return { lines, unavailableItems, totalQuantity, totalCents };
}

export function serializeCart(items: readonly CartItemRecord[]): string {
  const payload: PersistedCart = {
    version: CART_STORAGE_VERSION,
    items: items.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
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
  if (record.version !== CART_STORAGE_VERSION || !Array.isArray(record.items)) return [];

  const merged = new Map<string, CartItemRecord>();
  for (const entry of record.items) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.productId !== 'string' || item.productId.trim().length === 0) continue;
    if (item.variantId !== undefined && !isCartVariantId(item.variantId)) continue;
    if (typeof item.quantity !== 'number' || !Number.isInteger(item.quantity) || item.quantity <= 0) continue;

    const productId = item.productId.trim();
    const { variantId } = item;
    const key = cartItemKey(productId, variantId);
    const quantity = clampQuantity((merged.get(key)?.quantity ?? 0) + clampQuantity(item.quantity));
    merged.set(key, variantId === undefined ? { productId, quantity } : { productId, variantId, quantity });
  }

  return Array.from(merged.values());
}
