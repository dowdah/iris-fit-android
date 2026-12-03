import { formatPriceCents } from '../data/catalog';
import type { CatalogData, Product, ProductVariant } from '../types/catalog';

const COLOR_FAMILIES = [
  { id: 'brown', label: '棕色系', swatch: '#986947', pattern: /棕|褐|摩卡|brown/iu },
  { id: 'gray', label: '灰色系', swatch: '#7D8D99', pattern: /灰|grey|gray/iu },
  { id: 'green', label: '绿色系', swatch: '#3F8866', pattern: /绿|翡翠|green/iu },
  { id: 'blue', label: '蓝色系', swatch: '#4F8EBD', pattern: /蓝|blue/iu },
  { id: 'purple', label: '紫色系', swatch: '#8B70B1', pattern: /紫|purple|violet/iu },
  { id: 'red', label: '红粉色系', swatch: '#C65166', pattern: /红|赤|粉|red|pink/iu },
  { id: 'gold', label: '金色系', swatch: '#C48A37', pattern: /金|黄|橘|橙|gold|yellow|orange/iu },
  { id: 'black', label: '黑色系', swatch: '#302D31', pattern: /黑|black/iu },
  { id: 'white', label: '白色系', swatch: '#FAF8F5', pattern: /白|white|clear|透明/iu },
  { id: 'other', label: '其他色系', swatch: '#AB8D7C', pattern: null },
] as const;

type ColorFamily = typeof COLOR_FAMILIES[number]['id'];

const PRICE_BANDS = [
  { id: 'under-80', label: '低于 ¥80', minimum: 0, upper: 8000 },
  { id: '80-to-100', label: '¥80–99.99', minimum: 8000, upper: 10000 },
  { id: '100-up', label: '¥100 及以上', minimum: 10000, upper: Infinity },
] as const;

type PriceBand = typeof PRICE_BANDS[number]['id'];

export type DiscoveryFilters = {
  query: string;
  color: ColorFamily | null;
  cycle: string | null;
  price: PriceBand | null;
  diameter: number | null;
};

export const EMPTY_DISCOVERY_FILTERS: DiscoveryFilters = {
  query: '', color: null, cycle: null, price: null, diameter: null,
};

function normalizedText(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim();
}

function indexText(text: string): string {
  return normalizedText(text).replace(/[\s·・,，、。]+/gu, '');
}

function colorFromSwatch(swatch: string): ColorFamily {
  if (!/^#[\da-f]{6}$/iu.test(swatch)) return 'other';
  const red = parseInt(swatch.slice(1, 3), 16);
  const green = parseInt(swatch.slice(3, 5), 16);
  const blue = parseInt(swatch.slice(5, 7), 16);
  const high = Math.max(red, green, blue);
  const delta = high - Math.min(red, green, blue);
  if (high <= 52) return 'black';
  if (delta / high < 0.15) return high >= 220 ? 'white' : 'gray';

  let hue = (green - blue) / delta;
  if (high === green) hue = (blue - red) / delta + 2;
  if (high === blue) hue = (red - green) / delta + 4;
  hue = (hue + 6) % 6 * 60;
  if (hue < 15 || hue >= 318) return 'red';
  if (hue < 49) return high < 191 ? 'brown' : 'gold';
  if (hue < 66) return 'gold';
  if (hue < 169) return 'green';
  return hue < 252 ? 'blue' : 'purple';
}

export function getColorFamily(product: Pick<Product, 'toneLabel' | 'swatchHex'>) {
  const tone = normalizedText(product.toneLabel);
  return COLOR_FAMILIES.find((option) => option.pattern?.test(tone))?.id
    ?? colorFromSwatch(product.swatchHex);
}

function getWearCycle(product: Product) {
  return normalizedText(product.wearCycle);
}

function getGraphicDiameter(product: Product): number | null {
  const match = /^(\d+(?:\.\d+)?)\s*(?:mm|毫米)?$/iu.exec(normalizedText(product.graphicDiameterMm));
  const diameter = match ? Number(match[1]) : NaN;
  return Number.isFinite(diameter) && diameter > 0 ? diameter : null;
}

function getAvailableProductPrices(product: Product): readonly number[] {
  if (!product.variants?.length) return [product.priceCents];
  return product.variants.filter((variant) => variant.available !== false).map((variant) => variant.priceCents);
}

export function formatCatalogDisplayPrice(product: Product): string {
  const prices = getAvailableProductPrices(product);
  const first = prices[0];
  if (first === undefined) return '暂不可购';
  let low = first;
  let high = first;
  for (const price of prices) {
    low = Math.min(low, price);
    high = Math.max(high, price);
  }
  return low === high ? formatPriceCents(low) : `${formatPriceCents(low)}–${formatPriceCents(high)}`;
}

export function formatCatalogDisplayPackSpec(product: Product, selected?: ProductVariant): string {
  if (selected) return selected.packSpec ?? product.packSpec;
  return product.variants?.length ? '可选规格' : product.packSpec;
}

function priceFits(price: number, band: typeof PRICE_BANDS[number]) {
  return price >= band.minimum && price < band.upper;
}

export function getDiscoveryOptions(products: readonly Product[]) {
  const colorIds = new Set(products.map(getColorFamily));
  const cycles = new Map<string, string>();
  const diameters = new Set<number>();
  const prices = products.flatMap(getAvailableProductPrices);

  for (const product of products) {
    const cycle = getWearCycle(product);
    if (cycle && !cycles.has(cycle)) cycles.set(cycle, product.wearCycle.trim());
    const diameter = getGraphicDiameter(product);
    if (diameter !== null) diameters.add(diameter);
  }

  return {
    colors: COLOR_FAMILIES.filter(({ id }) => colorIds.has(id)),
    cycles: Array.from(cycles, ([id, label]) => ({ id, label })),
    prices: PRICE_BANDS.filter((band) => prices.some((price) => priceFits(price, band))),
    diameters: Array.from(diameters).sort((a, b) => a - b).map((id) => ({ id, label: `${id} mm` })),
  };
}

export function filterCatalogProducts(catalog: CatalogData, filters: DiscoveryFilters): Product[] {
  const terms = normalizedText(filters.query).split(/[\s·・,，、。]+/u).filter(Boolean);
  const categories = new Map(catalog.categories.map(({ id, label }) => [id, label]));
  const priceBand = PRICE_BANDS.find((band) => band.id === filters.price);

  return catalog.products.filter((product) => {
    const colorId = getColorFamily(product);
    if (filters.color && filters.color !== colorId) return false;
    if (filters.cycle && filters.cycle !== getWearCycle(product)) return false;
    if (filters.diameter !== null && filters.diameter !== getGraphicDiameter(product)) return false;
    if (priceBand && !getAvailableProductPrices(product).some((price) => priceFits(price, priceBand))) return false;
    if (!terms.length) return true;

    const searchable = [
      product.name, product.subtitle, product.description, product.toneLabel, product.swatchHex,
      product.wearCycle, product.packSpec, product.graphicDiameterMm,
      colorId, COLOR_FAMILIES.find(({ id }) => id === colorId)?.label ?? '',
      ...product.categoryIds.map((id) => categories.get(id) ?? ''),
      ...(product.variants ?? []).flatMap(({ label, packSpec }) => [label, packSpec ?? '']),
    ].map(indexText).join(' ');
    return terms.every((term) => searchable.includes(term));
  });
}
