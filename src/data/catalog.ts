import type { CategoryId, LensId, Product, ProductCategory } from '../types/catalog';

export const LENS_OPTIONS: readonly { id: LensId; label: string }[] = [
  { id: 'gray', label: '灰色镜片' },
  { id: 'brown', label: '棕色镜片' },
];

export const CATEGORIES: readonly ProductCategory[] = [
  { id: 'all', label: '全部' },
  { id: 'natural', label: '自然日常' },
  { id: 'mixed', label: '轻混血' },
  { id: 'daily', label: '舒适日抛' },
];

export const PRODUCTS: readonly Product[] = [
  {
    id: 'amber-brown-daily',
    name: '琥珀棕 · 日抛',
    subtitle: '柔光融瞳，日常通勤显温柔',
    lensId: 'brown',
    categoryIds: ['natural', 'daily'],
    featured: true,
    priceCents: 8900,
    wearCycle: '日抛',
    packSpec: '10 片装',
    diameterMm: '14.0 mm',
    graphicDiameterMm: '13.0 mm',
    waterContent: '38%',
    baseCurveMm: '8.6 mm',
    toneLabel: '暖琥珀棕',
    swatchHex: '#b37a52',
    ringHex: '#5c3c24',
    description:
      '暖调琥珀棕放射纹自然过渡到深棕边缘，提亮虹膜层次但不夸张扩瞳，适合素颜或淡妆日常佩戴。',
  },
  {
    id: 'cloud-gray-daily',
    name: '雾感灰 · 日抛',
    subtitle: '清冷雾蓝灰，轻量通透混血感',
    lensId: 'gray',
    categoryIds: ['mixed', 'daily'],
    featured: true,
    priceCents: 8900,
    wearCycle: '日抛',
    packSpec: '10 片装',
    diameterMm: '14.2 mm',
    graphicDiameterMm: '13.2 mm',
    waterContent: '38%',
    baseCurveMm: '8.6 mm',
    toneLabel: '柔雾冷灰',
    swatchHex: '#7d97a8',
    ringHex: '#3f5463',
    description:
      '低饱和冷调雾灰结合细密放射花纹，上眼呈现轻透玻璃珠质感，兼顾舒适日抛体验与轻混血妆效。',
  },
  {
    id: 'aurora-gray-monthly',
    name: '极光灰 · 月抛',
    subtitle: '细闪放射纹，上镜存在感更强',
    lensId: 'gray',
    categoryIds: ['mixed'],
    featured: true,
    priceCents: 6800,
    wearCycle: '月抛',
    packSpec: '2 片装',
    diameterMm: '14.4 mm',
    graphicDiameterMm: '13.5 mm',
    waterContent: '40%',
    baseCurveMm: '8.6 mm',
    toneLabel: '清透银灰',
    swatchHex: '#8ba4b5',
    ringHex: '#465d6d',
    description:
      '外圈锁边略宽且内圈银灰亮度更高，在室内光与自然光下都能拉开瞳色对比，适合拍照与轻欧美妆容。',
  },
  {
    id: 'mocha-brown-monthly',
    name: '摩卡棕 · 月抛',
    subtitle: '深焙可可底色，自然提神不突兀',
    lensId: 'brown',
    categoryIds: ['natural'],
    featured: false,
    priceCents: 6800,
    wearCycle: '月抛',
    packSpec: '2 片装',
    diameterMm: '14.2 mm',
    graphicDiameterMm: '13.1 mm',
    waterContent: '40%',
    baseCurveMm: '8.6 mm',
    toneLabel: '深焙摩卡棕',
    swatchHex: '#9c6844',
    ringHex: '#4f321e',
    description:
      '接近亚洲人原生瞳色的深焙摩卡棕，微扩着色直径让眼神更集中柔和，适合高频通勤佩戴。',
  },
];

export const CATALOG_BY_ID: Readonly<Record<string, Product>> = Object.fromEntries(
  PRODUCTS.map((product) => [product.id, product]),
);

export function isLensId(value: unknown): value is LensId {
  return value === 'gray' || value === 'brown';
}

export function getFeaturedProducts(): Product[] {
  return PRODUCTS.filter((product) => product.featured);
}

export function getProductsByCategory(categoryId: CategoryId): Product[] {
  if (categoryId === 'all') return [...PRODUCTS];
  return PRODUCTS.filter((product) => product.categoryIds.includes(categoryId));
}

export function getProductById(productId: string | null | undefined): Product | undefined {
  if (!productId || !Object.prototype.hasOwnProperty.call(CATALOG_BY_ID, productId)) {
    return undefined;
  }
  return CATALOG_BY_ID[productId];
}

export function getDefaultProductForLens(lensId: LensId): Product {
  const match = PRODUCTS.find((product) => product.lensId === lensId);
  if (match) return match;
  return PRODUCTS[0];
}

export function resolveProductForLensSwitch(currentProductId: string, targetLensId: LensId): Product {
  const current = getProductById(currentProductId);
  if (current && current.lensId === targetLensId) return current;
  return getDefaultProductForLens(targetLensId);
}

export function formatPriceCents(cents: number): string {
  const safeCents = Number.isFinite(cents) && cents >= 0 ? Math.round(cents) : 0;
  return `¥${(safeCents / 100).toFixed(2)}`;
}
