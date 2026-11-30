import { NativeModule, requireNativeModule } from 'expo';

// Coordinates in the EXIF-corrected image, before any UI scaling or cropping.
export type EyeBounds = { left: number; top: number; right: number; bottom: number };

export type TryOnPhoto = {
  status: 'ok';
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

declare class IrisFitModule extends NativeModule<{}> {
  ping(): string;
  renderTryOn(photoUri: string, lensId: string): Promise<TryOnResult>;
  clearTryOnSession(): Promise<void>;
}

export default requireNativeModule<IrisFitModule>('IrisFit');
