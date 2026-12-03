import { getLensById, getProductById } from '../data/catalog';
import type { LensTextureState } from '../catalog/lensTextureState';
import type { LensTexture, Product } from '../types/catalog';
import type { PhotoLens } from './photoSession';

export const MAX_COMPARISON_PRODUCTS = 3;

export function getComparisonProductIds(
  baseProductId: string,
  selectedIds: readonly string[],
  isAvailable: (productId: string) => boolean,
): string[] {
  const ids = new Set([baseProductId]);
  for (const id of selectedIds) {
    if (ids.size === MAX_COMPARISON_PRODUCTS) break;
    if (isAvailable(id)) ids.add(id);
  }
  return [...ids];
}

export function toggleComparisonProduct(
  ids: readonly string[],
  productId: string,
): readonly string[] {
  if (productId === ids[0]) return ids;
  if (ids.includes(productId)) return ids.filter(id => id !== productId);
  return ids.length < MAX_COMPARISON_PRODUCTS ? [...ids, productId] : ids;
}

export function getWipeSecondaryId(
  ids: readonly string[],
  primaryId: string,
  selectedId: string | null,
): string | undefined {
  if (selectedId && selectedId !== primaryId && ids.includes(selectedId)) return selectedId;
  return ids.find((id) => id !== primaryId);
}

export function getComparisonTextureError(status: LensTextureState['status'] | undefined): string | undefined {
  if (status === 'error') return '镜片纹理加载失败';
  if (status === 'idle' || status === undefined) return '镜片纹理尚未就绪';
  return undefined;
}

export function getRenderedComparisonProduct(
  renderedLens: PhotoLens | null | undefined,
  productsById: Readonly<Record<string, Product>>,
  lensesById: Readonly<Record<string, LensTexture>>,
): Product | undefined {
  const product = getProductById(productsById, renderedLens?.productId);
  if (renderedLens && product && getLensById(lensesById, product.lensId)?.sha256 === renderedLens.cacheKey) {
    return product;
  }
  return undefined;
}
