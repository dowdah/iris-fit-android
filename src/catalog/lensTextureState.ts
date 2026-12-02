import type { LensTexture } from '../types/catalog';

export type LensTextureState =
  | { status: 'ready'; uri: string; cacheKey: string }
  | { status: 'idle' | 'downloading' | 'error'; uri: null; cacheKey: string; errorCode?: string };

export function pendingLensTexture(
  lens: LensTexture,
  status: 'idle' | 'downloading' | 'error',
  errorCode?: string,
): LensTextureState {
  return { status, uri: null, cacheKey: lens.sha256, errorCode };
}
