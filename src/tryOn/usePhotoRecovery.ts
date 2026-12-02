import { useCallback, useEffect, useRef } from 'react';
import { AppState, ToastAndroid } from 'react-native';

import type { Navigation } from '../navigation';
import { clearPendingTryOnContext, consumePendingTryOnContext } from '../tryOnRecovery';
import { getPendingPhoto, subscribeToPendingPhoto } from './photoPicker';
import { createPhotoRecovery } from './photoRecovery';
import { photoWorkspace } from './photoWorkspace';

export function usePhotoRecovery(restore: (navigation: Navigation) => void) {
  const recovery = useRef<ReturnType<typeof createPhotoRecovery> | null>(null);
  const userNavigated = useRef(false);

  useEffect(() => {
    const current = createPhotoRecovery({
      readPhoto: getPendingPhoto,
      consumeContext: consumePendingTryOnContext,
      clearContext: clearPendingTryOnContext,
      discardPhoto: photoWorkspace.discard,
      restore,
      onUnrecoverable: () => ToastAndroid.show('无法恢复本次试戴，请重新选择商品。', ToastAndroid.LONG),
    });
    recovery.current = current;
    const check = () => void current.check().catch(() => {});
    // The Activity can restart before the original picker has returned a result.
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    const pickerSubscription = subscribeToPendingPhoto(check);
    if (userNavigated.current) current.abandon();
    else check();

    return () => {
      current.dispose();
      recovery.current = null;
      appStateSubscription.remove();
      pickerSubscription?.remove();
    };
  }, [restore]);

  return useCallback(() => {
    if (userNavigated.current) return;
    userNavigated.current = true;
    recovery.current?.abandon();
  }, []);
}
