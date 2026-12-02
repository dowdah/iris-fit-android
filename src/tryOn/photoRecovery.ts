import { parseReturnPath, restoreTryOn, type Navigation, type ReturnPath, type TryOnSource } from '../navigation';
import type { PhotoPickerOutcome } from './photoPickerResult';
import type { PhotoInput } from './photoSession';

export type PendingTryOnContext = {
  productId: string;
  source: TryOnSource;
  returnPath?: ReturnPath;
};

export function parsePendingTryOnContext(
  value: unknown,
  hasProduct: (id: string) => boolean,
): PendingTryOnContext | null {
  if (typeof value !== 'object' || value === null) return null;
  const { productId, source, returnPath, lensId } = value as Record<string, unknown>;
  if (typeof productId !== 'string' || !hasProduct(productId)) return null;
  if (source === 'detail' || source === 'cart') {
    const path = parseReturnPath(returnPath, productId, source, hasProduct);
    return { productId, source, returnPath: path };
  }
  if (source === undefined && (lensId === 'gray' || lensId === 'brown')) {
    return { productId, source: 'detail' };
  }
  return null;
}

type RecoveryDependencies = {
  readPhoto: () => Promise<PhotoPickerOutcome | null>;
  consumeContext: () => PendingTryOnContext | null;
  clearContext: () => void;
  discardPhoto: (input: PhotoInput) => void;
  restore: (navigation: Navigation) => void;
  onUnrecoverable: () => void;
};

export function createPhotoRecovery(dependencies: RecoveryDependencies) {
  let active = true;
  let handled = false;
  let queue = Promise.resolve();

  function restore(context: PendingTryOnContext, outcome: PhotoPickerOutcome) {
    dependencies.restore(restoreTryOn({
      screen: 'tryon',
      productId: context.productId,
      source: context.source,
      recoveredPhoto: outcome.status === 'selected' ? outcome.input : undefined,
      recoveryNotice: outcome.status === 'error' ? '无法恢复相册照片，请重新选图。' : undefined,
    }, context.returnPath));
  }

  function check() {
    const next = queue.then(async () => {
      if (!active) return;
      const outcome = await dependencies.readPhoto().catch(() => ({ status: 'error' } as const));
      if (!outcome) return;
      if (!active || handled) {
        if (outcome.status === 'selected') dependencies.discardPhoto(outcome.input);
        return;
      }
      handled = true;
      const context = dependencies.consumeContext();
      if (context) {
        restore(context, outcome);
      } else {
        if (outcome.status === 'selected') dependencies.discardPhoto(outcome.input);
        if (outcome.status !== 'canceled') dependencies.onUnrecoverable();
      }
    });
    queue = next.catch(() => {});
    return next;
  }

  return {
    check,
    abandon() {
      if (handled) return;
      handled = true;
      dependencies.clearContext();
      void check().catch(() => {});
    },
    dispose() { active = false; },
  };
}
