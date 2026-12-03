import { MAX_ITEM_QUANTITY } from '../commerceRules';
import {
  createCheckoutQuote,
  equalCheckoutQuotes,
  isDeliveryAddress,
  isSimulatedOrder,
  normalizeDeliveryAddress,
  normalizeProfileName,
  type CheckoutQuote,
  type DeliveryAddress,
  type DeliveryAddressInput,
  type SimulatedOrder,
} from '../orders/orderLogic';
import type { Product } from '../types/catalog';
import { addCartItem, cartItemKey, getCartQuantity, isCartVariantId, type CartItemRecord, type CartSummary } from './cartLogic';

export type CommerceSnapshot = {
  readonly items: readonly CartItemRecord[];
  readonly profileName: string;
  readonly orders: readonly SimulatedOrder[];
  readonly addresses: readonly DeliveryAddress[];
  readonly defaultAddressId: string | null;
  readonly favoriteProductIds: readonly string[];
};

export type PersistedCommerceSnapshot = CommerceSnapshot & {
  readonly version: 1 | 2 | 3;
  readonly revision: number;
};

export const EMPTY_COMMERCE_SNAPSHOT: CommerceSnapshot = {
  items: [],
  profileName: '',
  orders: [],
  addresses: [],
  defaultAddressId: null,
  favoriteProductIds: [],
};

export type CheckoutRejected =
  | { status: 'changed'; quote: CheckoutQuote; excludedCount: number }
  | { status: 'empty' | 'address-required' };

export type SubmitSimulatedOrderResult =
  | { status: 'placed'; order: SimulatedOrder }
  | CheckoutRejected
  | { status: 'busy' | 'unavailable' | 'save-failed' };

type ReorderQuantities = { addedQuantity: number; skippedQuantity: number };

export type ReorderSimulatedOrderResult =
  | ({ status: 'added' } & ReorderQuantities)
  | { status: 'empty'; skippedQuantity: number }
  | { status: 'busy' | 'unavailable' | 'save-failed' };

export function toggleFavoriteProduct(
  snapshot: CommerceSnapshot,
  productId: string,
  products: Readonly<Record<string, Product>>,
): CommerceSnapshot | null {
  if (snapshot.favoriteProductIds.includes(productId)) {
    return { ...snapshot, favoriteProductIds: snapshot.favoriteProductIds.filter(id => id !== productId) };
  }
  if (!Object.prototype.hasOwnProperty.call(products, productId)) return null;
  return { ...snapshot, favoriteProductIds: [...snapshot.favoriteProductIds, productId] };
}

export function prepareAddressSave(snapshot: CommerceSnapshot, input: DeliveryAddressInput, now: number):
  { snapshot: CommerceSnapshot; address: DeliveryAddress } | null {
  const existing = snapshot.addresses.find(address => address.id === input.id);
  if (input.id !== undefined && !existing) return null;
  let id = existing?.id;
  if (id === undefined) {
    const prefix = `ADDR-${now.toString(36).toUpperCase()}`;
    const takenIds = new Set([
      ...snapshot.addresses.map(address => address.id),
      ...snapshot.orders.map(order => order.deliveryAddress?.id),
    ]);
    let suffix = 1;
    while (takenIds.has(`${prefix}-${suffix}`)) suffix++;
    id = `${prefix}-${suffix}`;
  }
  const address = normalizeDeliveryAddress(input, id);
  if (!address) return null;
  if (existing && existing.recipient === address.recipient && existing.phone === address.phone
    && existing.detail === address.detail) {
    return { snapshot, address: existing };
  }
  const addresses = existing
    ? snapshot.addresses.map(item => item.id === address.id ? address : item)
    : [...snapshot.addresses, address];
  return {
    snapshot: { ...snapshot, addresses, defaultAddressId: snapshot.defaultAddressId ?? address.id },
    address,
  };
}

export function removeDeliveryAddress(snapshot: CommerceSnapshot, id: string): CommerceSnapshot | null {
  const addresses = snapshot.addresses.filter(address => address.id !== id);
  if (addresses.length === snapshot.addresses.length) return null;
  return {
    ...snapshot,
    addresses,
    defaultAddressId: snapshot.defaultAddressId === id ? addresses[0]?.id ?? null : snapshot.defaultAddressId,
  };
}

export function changeDefaultDeliveryAddress(snapshot: CommerceSnapshot, id: string): CommerceSnapshot | null {
  if (!snapshot.addresses.some(address => address.id === id)) return null;
  return snapshot.defaultAddressId === id ? snapshot : { ...snapshot, defaultAddressId: id };
}

export function prepareSimulatedCheckout(
  snapshot: CommerceSnapshot,
  summary: CartSummary,
  reviewedQuote: CheckoutQuote,
  createdAt: number,
  addressId: string,
  accountName = '',
): CheckoutRejected | { status: 'prepared'; snapshot: CommerceSnapshot; order: SimulatedOrder } {
  if (summary.lines.length === 0) return { status: 'empty' };
  const quote = createCheckoutQuote(summary);
  if (!equalCheckoutQuotes(reviewedQuote, quote)) {
    return { status: 'changed', quote, excludedCount: summary.unavailableItems.length };
  }
  const address = snapshot.addresses.find(candidate => candidate.id === addressId);
  if (!address) return { status: 'address-required' };

  const order: SimulatedOrder = {
    ...quote,
    id: `IRIS-${createdAt.toString(36).toUpperCase()}-${(snapshot.orders.length + 1).toString(36).toUpperCase()}`,
    createdAt,
    profileName: snapshot.profileName || normalizeProfileName(accountName) || '',
    deliveryAddress: { ...address },
  };
  const orderedQuantities = new Map(order.lines.map(line => [cartItemKey(line.productId, line.variantId), line.quantity]));
  const items = snapshot.items.flatMap(item => {
    const quantity = orderedQuantities.get(cartItemKey(item.productId, item.variantId));
    if (quantity === undefined) return [item];
    if (item.quantity <= quantity) return [];
    return [{ ...item, quantity: item.quantity - quantity }];
  });
  return {
    status: 'prepared',
    order,
    snapshot: { ...snapshot, items, orders: [order, ...snapshot.orders] },
  };
}

export function cancelOrder(snapshot: CommerceSnapshot, id: string, now: number): CommerceSnapshot | null {
  const order = snapshot.orders.find(item => item.id === id);
  if (!order) return null;
  if (order.cancelledAt !== undefined) return snapshot;
  const cancelled = { ...order, cancelledAt: Math.max(now, order.createdAt) };
  return { ...snapshot, orders: snapshot.orders.map(item => item.id === id ? cancelled : item) };
}

export function prepareSimulatedReorder(
  snapshot: CommerceSnapshot,
  id: string,
  products: Readonly<Record<string, Product>>,
): { status: 'missing' } | { status: 'empty'; skippedQuantity: number }
  | ({ status: 'prepared'; snapshot: CommerceSnapshot } & ReorderQuantities) {
  const order = snapshot.orders.find(item => item.id === id);
  if (!order) return { status: 'missing' };

  let items = snapshot.items;
  let addedQuantity = 0;
  for (const { productId, variantId, quantity } of order.lines) {
    const currentQuantity = getCartQuantity(items, productId, variantId);
    const nextItems = addCartItem(items, productId, products, quantity, variantId);
    const added = getCartQuantity(nextItems, productId, variantId) - currentQuantity;
    if (added === 0) continue;
    items = nextItems;
    addedQuantity += added;
  }
  const skippedQuantity = order.totalQuantity - addedQuantity;
  return addedQuantity === 0
    ? { status: 'empty', skippedQuantity }
    : { status: 'prepared', snapshot: { ...snapshot, items }, addedQuantity, skippedQuantity };
}

function isCartItem(value: unknown): value is CartItemRecord {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Partial<CartItemRecord>;
  return typeof item.productId === 'string' && item.productId.length > 0
    && (item.variantId === undefined || isCartVariantId(item.variantId))
    && typeof item.quantity === 'number' && Number.isInteger(item.quantity)
    && item.quantity >= 1 && item.quantity <= MAX_ITEM_QUANTITY;
}

export function parseCommerceSnapshot(raw: string): PersistedCommerceSnapshot | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if ((record.version !== 1 && record.version !== 2 && record.version !== 3) || typeof record.revision !== 'number'
      || !Number.isSafeInteger(record.revision) || record.revision < 1
      || typeof record.profileName !== 'string'
      || normalizeProfileName(record.profileName) !== record.profileName
      || !Array.isArray(record.items) || !record.items.every(isCartItem)
      || !Array.isArray(record.orders) || !record.orders.every(isSimulatedOrder)) {
      return null;
    }
    if (new Set(record.items.map(item => cartItemKey(item.productId, item.variantId))).size !== record.items.length
      || new Set(record.orders.map(order => order.id)).size !== record.orders.length) {
      return null;
    }
    const addresses = record.version === 1 ? [] : record.addresses;
    const defaultAddressId = record.version === 1 ? null : record.defaultAddressId;
    if (!Array.isArray(addresses) || !addresses.every(isDeliveryAddress)
      || new Set(addresses.map(address => address.id)).size !== addresses.length
      || (addresses.length === 0 ? defaultAddressId !== null
        : typeof defaultAddressId !== 'string' || !addresses.some(address => address.id === defaultAddressId))) {
      return null;
    }
    const favoriteProductIds = record.version === 3 ? record.favoriteProductIds : [];
    if (!Array.isArray(favoriteProductIds)
      || !favoriteProductIds.every((id): id is string => typeof id === 'string' && id.trim() === id && id.length > 0)
      || new Set(favoriteProductIds).size !== favoriteProductIds.length) {
      return null;
    }
    return {
      version: record.version,
      revision: record.revision,
      items: record.items,
      profileName: record.profileName,
      orders: record.orders,
      addresses,
      defaultAddressId: typeof defaultAddressId === 'string' ? defaultAddressId : null,
      favoriteProductIds,
    };
  } catch {
    return null;
  }
}
