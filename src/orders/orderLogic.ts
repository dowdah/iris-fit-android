import { cartItemKey, isCartVariantId, type CartSummary } from '../cart/cartLogic';
import { MAX_CART_TOTAL_CENTS, MAX_ITEM_QUANTITY } from '../commerceRules';

export const MAX_PROFILE_NAME_LENGTH = 24;
export const MAX_DELIVERY_RECIPIENT_LENGTH = 30;
export const MAX_DELIVERY_DETAIL_LENGTH = 160;

export type DeliveryAddress = {
  readonly id: string;
  readonly recipient: string;
  readonly phone: string;
  readonly detail: string;
};

export type DeliveryAddressInput = Omit<DeliveryAddress, 'id'> & { readonly id?: string };

export type OrderLine = {
  readonly productId: string;
  readonly productName: string;
  readonly variantId?: string;
  readonly variantLabel?: string;
  readonly packSpec?: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
  readonly subtotalCents: number;
};

export type CheckoutQuote = {
  readonly lines: readonly (OrderLine & { readonly packSpec: string })[];
  readonly totalQuantity: number;
  readonly totalCents: number;
};

export type SimulatedOrder = Omit<CheckoutQuote, 'lines'> & {
  readonly lines: readonly OrderLine[];
  readonly id: string;
  readonly createdAt: number;
  readonly profileName: string;
  readonly deliveryAddress?: DeliveryAddress;
  readonly cancelledAt?: number;
};

export function createCheckoutQuote(summary: CartSummary): CheckoutQuote {
  return {
    lines: summary.lines.map(({ product, variant, quantity, unitPriceCents, subtotalCents }) => ({
      productId: product.id,
      productName: product.name,
      packSpec: variant?.packSpec ?? product.packSpec,
      quantity,
      unitPriceCents,
      subtotalCents,
      ...(variant ? { variantId: variant.id, variantLabel: variant.label } : {}),
    })),
    totalQuantity: summary.totalQuantity,
    totalCents: summary.totalCents,
  };
}

export function equalCheckoutQuotes(left: CheckoutQuote, right: CheckoutQuote): boolean {
  return left.totalCents === right.totalCents
    && left.totalQuantity === right.totalQuantity
    && left.lines.length === right.lines.length
    && left.lines.every((line, index) => {
      const other = right.lines[index];
      return line.productId === other.productId
        && line.productName === other.productName
        && line.variantId === other.variantId
        && line.variantLabel === other.variantLabel
        && line.packSpec === other.packSpec
        && line.quantity === other.quantity
        && line.unitPriceCents === other.unitPriceCents
        && line.subtotalCents === other.subtotalCents;
    });
}

export function normalizeProfileName(name: string): string | null {
  const trimmed = name.trim();
  return trimmed.length <= MAX_PROFILE_NAME_LENGTH && !/[\u0000-\u001f\u007f]/u.test(trimmed)
    ? trimmed
    : null;
}

const VISIBLE_TEXT = /[^\p{White_Space}\p{Cf}]/u;

export function normalizeNewProfileName(name: string): string | null {
  const normalized = normalizeProfileName(name);
  if (normalized && (!VISIBLE_TEXT.test(normalized) || /[\u2028\u2029]/u.test(normalized))) return null;
  return normalized;
}

const DELIVERY_PHONE = /^\+?\d{7,15}$/u;

function normalizeDeliveryPhone(phone: string): string {
  return phone.trim().replace(/[ ()-]/gu, '');
}

export function validateDeliveryAddress(input: DeliveryAddressInput) {
  const errors: Partial<Record<'recipient' | 'phone' | 'detail', string>> = {};
  const recipient = input.recipient.trim();
  const detail = input.detail.trim();
  if (!VISIBLE_TEXT.test(recipient) || recipient.length > MAX_DELIVERY_RECIPIENT_LENGTH
    || /[\u0000-\u001f\u007f\u2028\u2029]/u.test(recipient)) {
    errors.recipient = '请输入 1–30 个字符的收件人姓名。';
  }
  if (!DELIVERY_PHONE.test(normalizeDeliveryPhone(input.phone))) {
    errors.phone = '请输入 7–15 位数字的联系电话，可加国际区号。';
  }
  if (!VISIBLE_TEXT.test(detail) || detail.length > MAX_DELIVERY_DETAIL_LENGTH
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(detail)) {
    errors.detail = '请输入 1–160 个字符的详细地址。';
  }
  return errors;
}

export function normalizeDeliveryAddress(input: DeliveryAddressInput, id: string): DeliveryAddress | null {
  if (Object.keys(validateDeliveryAddress(input)).length > 0) return null;
  return {
    id,
    recipient: input.recipient.trim(),
    phone: normalizeDeliveryPhone(input.phone),
    detail: input.detail.trim(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDeliveryAddress(value: unknown): value is DeliveryAddress {
  if (!isRecord(value)) return false;
  const { id, recipient, phone, detail } = value;
  return typeof id === 'string' && id.length > 0 && id === id.trim()
    && typeof recipient === 'string' && recipient === recipient.trim()
    && typeof phone === 'string' && DELIVERY_PHONE.test(phone)
    && typeof detail === 'string' && detail === detail.trim()
    && Object.keys(validateDeliveryAddress({ recipient, phone, detail })).length === 0;
}

function isOrderTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;
}

function isOrderLine(value: unknown): value is OrderLine {
  if (!isRecord(value)) return false;
  return typeof value.productId === 'string' && value.productId.length > 0
    && typeof value.productName === 'string' && value.productName.length > 0
    && (value.variantId === undefined
      ? value.variantLabel === undefined
      : isCartVariantId(value.variantId) && typeof value.variantLabel === 'string' && value.variantLabel.trim().length > 0)
    && (value.packSpec === undefined || (typeof value.packSpec === 'string' && value.packSpec.trim().length > 0))
    && typeof value.quantity === 'number' && Number.isInteger(value.quantity)
    && value.quantity >= 1 && value.quantity <= MAX_ITEM_QUANTITY
    && typeof value.unitPriceCents === 'number' && Number.isSafeInteger(value.unitPriceCents)
    && value.unitPriceCents >= 0
    && value.subtotalCents === value.unitPriceCents * value.quantity;
}

export function isSimulatedOrder(value: unknown): value is SimulatedOrder {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || value.id.length === 0
    || !isOrderTimestamp(value.createdAt)
    || (value.cancelledAt !== undefined && (!isOrderTimestamp(value.cancelledAt) || value.cancelledAt < value.createdAt))
    || (value.deliveryAddress !== undefined && !isDeliveryAddress(value.deliveryAddress))
    || typeof value.profileName !== 'string' || normalizeProfileName(value.profileName) !== value.profileName
    || !Array.isArray(value.lines) || value.lines.length === 0 || !value.lines.every(isOrderLine)) {
    return false;
  }

  let quantity = 0;
  let cents = 0;
  const lineKeys = new Set<string>();
  for (const line of value.lines) {
    const key = cartItemKey(line.productId, line.variantId);
    if (lineKeys.has(key)) return false;
    lineKeys.add(key);
    quantity += line.quantity;
    cents += line.subtotalCents;
  }
  return quantity === value.totalQuantity && cents === value.totalCents && cents <= MAX_CART_TOTAL_CENTS;
}
