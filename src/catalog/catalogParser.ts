import { MAX_CART_TOTAL_CENTS, MAX_ITEM_QUANTITY } from '../commerceRules';
import type {
  CachedCatalogEnvelope,
  CatalogData,
  LensTexture,
  Product,
  ProductCategory,
  ProductVariant,
} from '../types/catalog';
import {
  ALLOWED_LENS_URL_PREFIX,
  MAX_LENS_PNG_DIM,
  MIN_LENS_PNG_DIM,
} from './catalogConfig';

const ID_RE = /^[a-z0-9-]+$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isPriceCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_CART_TOTAL_CENTS;
}

function readProductVariants(value: unknown): ProductVariant[] | null {
  if (!Array.isArray(value)) return null;
  const ids = new Set<string>();
  const variants: ProductVariant[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const id = readNonEmptyString(item.id);
    const label = readNonEmptyString(item.label);
    const packSpec = item.packSpec === undefined ? undefined : readNonEmptyString(item.packSpec);
    const { available, priceCents } = item;
    if (!id || !ID_RE.test(id) || ids.has(id) || !label || packSpec === null || !isPriceCents(priceCents)
      || (available !== undefined && typeof available !== 'boolean')) {
      return null;
    }
    ids.add(id);
    variants.push({
      id, label, priceCents,
      ...(packSpec === undefined ? {} : { packSpec }),
      ...(available === undefined ? {} : { available }),
    });
  }
  return variants;
}

export function parseRemoteCatalog(raw: unknown): CatalogData | null {
  if (!isRecord(raw)) return null;
  if (raw.schemaVersion !== 1) return null;

  const revision = readNonEmptyString(raw.revision);
  const updatedAt = readNonEmptyString(raw.updatedAt);
  if (!revision || !updatedAt || Number.isNaN(Date.parse(updatedAt))) {
    return null;
  }

  if (!Array.isArray(raw.categories) || raw.categories.length === 0) return null;
  const categories: ProductCategory[] = [];
  const categoryIdSet = new Set<string>();
  for (const item of raw.categories) {
    if (!isRecord(item)) return null;
    const id = readNonEmptyString(item.id);
    const label = readNonEmptyString(item.label);
    if (!id || !label || !ID_RE.test(id) || categoryIdSet.has(id)) {
      return null;
    }
    categoryIdSet.add(id);
    categories.push({ id, label });
  }
  if (categories[0]?.id !== 'all') return null;

  if (!Array.isArray(raw.lenses) || raw.lenses.length === 0) return null;
  const lenses: LensTexture[] = [];
  const lensIdSet = new Set<string>();
  for (const item of raw.lenses) {
    if (!isRecord(item)) return null;
    const id = readNonEmptyString(item.id);
    const label = readNonEmptyString(item.label);
    const textureUrl = readNonEmptyString(item.textureUrl);
    const sha256 = readNonEmptyString(item.sha256);
    const { width, height } = item;

    if (!id || !label || !textureUrl || !sha256) return null;
    if (!ID_RE.test(id) || lensIdSet.has(id) || !SHA256_RE.test(sha256)) {
      return null;
    }
    if (
      typeof width !== 'number' ||
      !Number.isInteger(width) ||
      width < MIN_LENS_PNG_DIM ||
      width > MAX_LENS_PNG_DIM ||
      typeof height !== 'number' ||
      !Number.isInteger(height) ||
      height < MIN_LENS_PNG_DIM ||
      height > MAX_LENS_PNG_DIM
    ) {
      return null;
    }

    const expectedUrl = `${ALLOWED_LENS_URL_PREFIX}${id}-${sha256.slice(0, 8)}.png`;
    if (textureUrl !== expectedUrl) return null;

    lensIdSet.add(id);
    lenses.push({ id, label, textureUrl, sha256, width, height });
  }

  if (!Array.isArray(raw.products) || raw.products.length === 0) return null;
  const products: Product[] = [];
  const productIdSet = new Set<string>();
  let maximumCartCents = 0;
  for (const item of raw.products) {
    if (!isRecord(item)) return null;
    const id = readNonEmptyString(item.id);
    const name = readNonEmptyString(item.name);
    const subtitle = readNonEmptyString(item.subtitle);
    const lensId = readNonEmptyString(item.lensId);
    const wearCycle = readNonEmptyString(item.wearCycle);
    const packSpec = readNonEmptyString(item.packSpec);
    const diameterMm = readNonEmptyString(item.diameterMm);
    const graphicDiameterMm = readNonEmptyString(item.graphicDiameterMm);
    const waterContent = readNonEmptyString(item.waterContent);
    const baseCurveMm = readNonEmptyString(item.baseCurveMm);
    const toneLabel = readNonEmptyString(item.toneLabel);
    const swatchHex = readNonEmptyString(item.swatchHex);
    const ringHex = readNonEmptyString(item.ringHex);
    const description = readNonEmptyString(item.description);

    if (
      !id ||
      !name ||
      !subtitle ||
      !lensId ||
      !wearCycle ||
      !packSpec ||
      !diameterMm ||
      !graphicDiameterMm ||
      !waterContent ||
      !baseCurveMm ||
      !toneLabel ||
      !swatchHex ||
      !ringHex ||
      !description
    ) {
      return null;
    }

    if (!ID_RE.test(id) || productIdSet.has(id)) return null;
    if (!lensIdSet.has(lensId)) return null;
    if (!HEX_RE.test(swatchHex) || !HEX_RE.test(ringHex)) return null;
    if (!isPriceCents(item.priceCents)) return null;
    const variants = item.variants === undefined ? undefined : readProductVariants(item.variants);
    if (variants === null) return null;
    const offeredPrices = variants?.filter((variant) => variant.available !== false).map((variant) => variant.priceCents) ?? [];
    // An upgraded cart can contain both the legacy product line and separate variant lines.
    for (const priceCents of [item.priceCents, ...offeredPrices]) {
      const maximumSubtotalCents = priceCents * MAX_ITEM_QUANTITY;
      if (maximumSubtotalCents > MAX_CART_TOTAL_CENTS - maximumCartCents) return null;
      maximumCartCents += maximumSubtotalCents;
    }

    if (!Array.isArray(item.categoryIds) || item.categoryIds.length === 0) return null;
    const categoryIds: string[] = [];
    const seenProductCats = new Set<string>();
    for (const cid of item.categoryIds) {
      if (typeof cid !== 'string' || cid === 'all' || !categoryIdSet.has(cid) || seenProductCats.has(cid)) {
        return null;
      }
      seenProductCats.add(cid);
      categoryIds.push(cid);
    }

    productIdSet.add(id);
    products.push({
      id,
      name,
      subtitle,
      lensId,
      categoryIds,
      priceCents: item.priceCents,
      wearCycle,
      packSpec,
      diameterMm,
      graphicDiameterMm,
      waterContent,
      baseCurveMm,
      toneLabel,
      swatchHex,
      ringHex,
      description,
      ...(variants === undefined ? {} : { variants }),
    });
  }

  if (!Array.isArray(raw.featuredProductIds)) return null;
  const featuredProductIds: string[] = [];
  const seenFeatured = new Set<string>();
  for (const pid of raw.featuredProductIds) {
    if (typeof pid !== 'string' || !productIdSet.has(pid) || seenFeatured.has(pid)) {
      return null;
    }
    seenFeatured.add(pid);
    featuredProductIds.push(pid);
  }

  return {
    schemaVersion: 1,
    revision,
    updatedAt,
    categories,
    featuredProductIds,
    lenses,
    products,
  };
}

export function parseCachedCatalogEnvelope(rawText: string): CachedCatalogEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  const etag =
    parsed.etag === null
      ? null
      : typeof parsed.etag === 'string' && parsed.etag.length > 0
        ? parsed.etag
        : null;
  const fetchedAtMs =
    typeof parsed.fetchedAtMs === 'number' && Number.isFinite(parsed.fetchedAtMs) && parsed.fetchedAtMs >= 0
      ? parsed.fetchedAtMs
      : 0;
  const catalog = parseRemoteCatalog(parsed.catalog);
  if (!catalog) return null;

  return {
    etag,
    fetchedAtMs,
    catalog,
  };
}
