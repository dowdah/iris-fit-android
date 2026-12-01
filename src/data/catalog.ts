import type {
  CatalogData,
  CategoryId,
  LensId,
  LensTexture,
  Product,
} from '../types/catalog';

export function buildProductMap(products: readonly Product[]): Readonly<Record<string, Product>> {
  const map: Record<string, Product> = {};
  for (const product of products) {
    map[product.id] = product;
  }
  return map;
}

export function buildLensMap(lenses: readonly LensTexture[]): Readonly<Record<string, LensTexture>> {
  const map: Record<string, LensTexture> = {};
  for (const lens of lenses) {
    map[lens.id] = lens;
  }
  return map;
}

export function getFeaturedProducts(
  catalog: CatalogData | null,
  productsById?: Readonly<Record<string, Product>>,
): Product[] {
  if (!catalog) return [];
  const lookup = productsById ?? buildProductMap(catalog.products);
  const featured: Product[] = [];
  for (const id of catalog.featuredProductIds) {
    const product = getProductById(lookup, id);
    if (product) featured.push(product);
  }
  return featured;
}

export function resolveFeaturedIndex(
  featured: readonly Pick<Product, 'id'>[],
  selection: { id: string | undefined; index: number },
): number {
  const matchingIndex = featured.findIndex((product) => product.id === selection.id);
  return matchingIndex >= 0 ? matchingIndex : Math.max(0, Math.min(selection.index, featured.length - 1));
}

export function resolveCategory(catalog: CatalogData | null, categoryId: CategoryId): CategoryId {
  return !catalog || catalog.categories.some((category) => category.id === categoryId)
    ? categoryId : 'all';
}

export function getProductsByCategory(
  catalog: CatalogData | null,
  categoryId: CategoryId,
): Product[] {
  if (!catalog) return [];
  if (categoryId === 'all') return [...catalog.products];
  return catalog.products.filter((product) => product.categoryIds.includes(categoryId));
}

export function getProductById(
  productsById: Readonly<Record<string, Product>>,
  productId: string | null | undefined,
): Product | undefined {
  if (!productId || !Object.prototype.hasOwnProperty.call(productsById, productId)) {
    return undefined;
  }
  return productsById[productId];
}

export function getLensById(
  lensesById: Readonly<Record<string, LensTexture>>,
  lensId: LensId | null | undefined,
): LensTexture | undefined {
  if (!lensId || !Object.prototype.hasOwnProperty.call(lensesById, lensId)) {
    return undefined;
  }
  return lensesById[lensId];
}

export function formatPriceCents(cents: number): string {
  const safeCents = Number.isFinite(cents) && cents >= 0 ? Math.round(cents) : 0;
  return `¥${(safeCents / 100).toFixed(2)}`;
}
