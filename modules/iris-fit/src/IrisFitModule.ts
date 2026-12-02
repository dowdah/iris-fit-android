import { NativeModule, requireNativeModule } from 'expo';
import type { ViewProps } from 'react-native';

// Coordinates in the EXIF-corrected image, before any UI scaling or cropping.
export type EyeBounds = { left: number; top: number; right: number; bottom: number };

export type LiveTrackingState = 'idle' | 'tracking' | 'blink' | 'no-face' | 'multi-face';

export type LiveTryOnStatusEvent = {
  cameraState: 'idle' | 'binding' | 'bound' | 'frame-error' | 'failed';
  inferenceState: 'idle' | 'starting' | 'ready' | 'failed';
  trackingState: LiveTrackingState;
  cameraError?: 'camera-permission-denied' | 'camera-bind-failed' | 'camera-frame-invalid';
  inferenceError?: 'model-unavailable' | 'detection-failed';
  actualDelegate?: 'gpu' | 'cpu';
  inferenceMs?: number;
  fps?: number;
};

export type LiveDelegateMode = 'auto' | 'gpu' | 'cpu';
export type LiveRenderModeProp = 'smooth' | 'synced';

export type IrisFitLiveViewProps = ViewProps & {
  active: boolean;
  textureUri?: string;
  textureCacheKey?: string;
  showLens: boolean;
  debugStatsEnabled?: boolean;
  delegateMode?: LiveDelegateMode;
  renderMode?: LiveRenderModeProp;
  cameraRetry?: number;
  inferenceRetry?: number;
  onLiveStatusChange?: (event: { nativeEvent: LiveTryOnStatusEvent }) => void;
};

export type TryOnPhoto = {
  status: 'ok';
  resultId: string;
  originalUri: string;
  previewUri: string;
  width: number;
  height: number;
  // Older development APKs do not expose this optional capability.
  eyeBounds?: EyeBounds;
};

export type TryOnResult =
  | TryOnPhoto
  | { status: 'no-face' | 'eyes-not-usable' }
  | { status: 'error'; code: string };

export type TryOnPhotoPickerResult =
  | { canceled: true; assets: null }
  | { canceled: false; assets: [{ uri: string }] };

export type LensTextureVerifyResult =
  | { valid: true; width: number; height: number; byteSize: number }
  | { valid: false; code: string };

declare class IrisFitModule extends NativeModule<{ onPendingTryOnPhoto: () => void }> {
  ping(): string;
  pickTryOnPhoto?(): Promise<TryOnPhotoPickerResult>;
  getPendingTryOnPhoto?(): Promise<TryOnPhotoPickerResult | null>;
  persistCatalogSnapshot(json: string): Promise<void>;
  persistLivePreferencesSnapshot(json: string): Promise<void>;
  verifyLensTexture(fileUri: string, expectedSha256: string): Promise<LensTextureVerifyResult>;
  renderTryOn(photoUri: string, textureUri: string, cacheKey: string): Promise<TryOnResult>;
  releaseTryOnResult(resultId: string): Promise<void>;
  clearTryOnSession(): Promise<void>;
}

export default requireNativeModule<IrisFitModule>('IrisFit');
