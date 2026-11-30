import { NativeModule, requireNativeModule } from 'expo';

export type TryOnResult =
  | { status: 'ok'; originalUri: string; previewUri: string; width: number; height: number }
  | { status: 'no-face' | 'eyes-not-usable' }
  | { status: 'error'; code: string };

declare class IrisFitModule extends NativeModule<{}> {
  ping(): string;
  renderTryOn(photoUri: string, lensId: string): Promise<TryOnResult>;
  clearTryOnSession(): Promise<void>;
}

export default requireNativeModule<IrisFitModule>('IrisFit');
