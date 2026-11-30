export type LensId = 'gray' | 'brown';

export type CategoryId = 'all' | 'natural' | 'mixed' | 'daily';

export type ProductCategory = {
  id: CategoryId;
  label: string;
};

export type Product = {
  id: string;
  name: string;
  subtitle: string;
  lensId: LensId;
  categoryIds: readonly Exclude<CategoryId, 'all'>[];
  featured: boolean;
  priceCents: number;
  wearCycle: '日抛' | '月抛';
  packSpec: string;
  diameterMm: string;
  graphicDiameterMm: string;
  waterContent: string;
  baseCurveMm: string;
  toneLabel: string;
  swatchHex: string;
  ringHex: string;
  description: string;
};
