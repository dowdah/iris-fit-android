import { NativeModule, requireNativeModule } from 'expo';

declare class IrisFitModule extends NativeModule<{}> {
  ping(): string;
}

export default requireNativeModule<IrisFitModule>('IrisFit');
