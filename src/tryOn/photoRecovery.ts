import { parseReturnPath, restoreTryOn, type Navigation, type ReturnPath, type TryOnSource } from '../navigation';
import { MAX_COMPARISON_PRODUCTS } from './photoComparison';
import type { PhotoPickerOutcome } from './photoPickerResult';
import type { PhotoInput } from './photoSession';

export type PendingTryOnContext = {
  accountId?: string | null;
  productId: string;
  source: TryOnSource;
  returnPath?: ReturnPath;
  comparisonProductIds?: readonly string[];
  activeProductId?: string;
};

export function parsePendingTryOnContext(
  value: unknown,
  hasProduct: (id: string) => boolean,
): PendingTryOnContext | null {
  if (typeof value !== 'object' || value === null) return null;
  const { accountId, productId, source, returnPath, lensId, comparisonProductIds, activeProductId } =
    value as Record<string, unknown>;
  if (typeof productId !== 'string' || !hasProduct(productId)) return null;
  if (accountId !== undefined && accountId !== null && (typeof accountId !== 'string' || !accountId)) return null;
  if (source === 'detail' || source === 'cart' || source === 'favorites' || source === 'history') {
    const path = parseReturnPath(returnPath, productId, source, hasProduct);
    const comparison = Array.isArray(comparisonProductIds) && comparisonProductIds.length <= MAX_COMPARISON_PRODUCTS
      ? [...new Set(comparisonProductIds.filter((id): id is string => typeof id === 'string' && hasProduct(id)))]
      : [];
    const context: PendingTryOnContext = { productId, source, returnPath: path };
    if (accountId !== undefined) context.accountId = accountId;
    if (comparison.length > 0) context.comparisonProductIds = comparison;
    if (typeof activeProductId === 'string' && comparison.includes(activeProductId)) context.activeProductId = activeProductId;
    return context;
  }
  if (source === undefined && (lensId === 'gray' || lensId === 'brown')) {
    return { productId, source: 'detail', ...(accountId !== undefined && { accountId }) };
  }
  return null;
}

export type PhotoRecoveryTarget = {
  accountId: string | null;
  restore: (navigation: Navigation) => void;
};

type RecoveryDependencies = {
  getTarget: () => PhotoRecoveryTarget | null;
  readPhoto: () => Promise<PhotoPickerOutcome | null>;
  consumeContext: () => PendingTryOnContext | null;
  clearContext: () => void;
  discardPhoto: (input: PhotoInput) => void;
  onUnrecoverable: () => void;
};

export function createPhotoRecovery(dependencies: RecoveryDependencies) {
  let active = true;
  let state: 'waiting' | 'handled' | 'abandoned' = 'waiting';
  let pendingOutcome: PhotoPickerOutcome | null = null;
  let queue = Promise.resolve();

  function restore(target: PhotoRecoveryTarget, context: PendingTryOnContext, outcome: PhotoPickerOutcome) {
    target.restore(restoreTryOn({
      screen: 'tryon',
      productId: context.productId,
      source: context.source,
      ...(context.comparisonProductIds && { comparisonProductIds: context.comparisonProductIds }),
      ...(context.activeProductId && { activeProductId: context.activeProductId }),
      ...(outcome.status === 'selected' && context.accountId === undefined && { legacyRecoveredPhoto: true }),
      recoveredPhoto: outcome.status === 'selected' ? outcome.input : undefined,
      recoveryNotice: outcome.status === 'error' ? '无法恢复相册照片，请重新选图。' : undefined,
    }, context.returnPath));
  }

  function discard(outcome: PhotoPickerOutcome | null) {
    if (outcome?.status === 'selected') dependencies.discardPhoto(outcome.input);
  }

  function check() {
    const next = queue.then(async () => {
      if (!active || state === 'handled') return;
      // The native read consumes the result. Leave it there while the account is unverified.
      if (state === 'waiting' && !dependencies.getTarget()) return;
      const outcome = pendingOutcome ?? await dependencies.readPhoto().catch(() => ({ status: 'error' } as const));
      pendingOutcome = null;
      if (!outcome) return;
      if (!active || state === 'abandoned') {
        discard(outcome);
        return;
      }
      const target = dependencies.getTarget();
      if (!target) {
        pendingOutcome = outcome;
        return;
      }
      state = 'handled';
      const context = dependencies.consumeContext();
      if (context && (context.accountId === undefined || context.accountId === target.accountId)) {
        restore(target, context, outcome);
      } else {
        discard(outcome);
        if (outcome.status !== 'canceled') dependencies.onUnrecoverable();
      }
    });
    queue = next.catch(() => {});
    return next;
  }

  return {
    check,
    abandon() {
      if (state !== 'waiting') return;
      state = 'abandoned';
      dependencies.clearContext();
      void check().catch(() => {});
    },
    dispose() {
      active = false;
      discard(pendingOutcome);
      pendingOutcome = null;
    },
  };
}
