export type LensId = string;

export type CategoryId = string;

export type ProductCategory = {
  id: CategoryId;
  label: string;
};

export type LensTexture = {
  id: LensId;
  label: string;
  texturePath: string;
  sha256: string;
  width: number;
  height: number;
};

export type ProductVariant = {
  id: string;
  label: string;
  priceCents: number;
  packSpec?: string;
  available?: boolean;
};

export type Product = {
  id: string;
  name: string;
  subtitle: string;
  lensId: LensId;
  categoryIds: readonly CategoryId[];
  priceCents: number;
  wearCycle: string;
  packSpec: string;
  diameterMm: string;
  graphicDiameterMm: string;
  waterContent: string;
  baseCurveMm: string;
  toneLabel: string;
  swatchHex: string;
  ringHex: string;
  description: string;
  variants?: readonly ProductVariant[];
};

export type CatalogData = {
  schemaVersion: 1;
  revision: string;
  updatedAt: string;
  categories: readonly ProductCategory[];
  featuredProductIds: readonly string[];
  lenses: readonly LensTexture[];
  products: readonly Product[];
};

export type CachedCatalogEnvelope = {
  endpoint: string;
  etag: string | null;
  fetchedAtMs: number;
  catalog: CatalogData;
};
