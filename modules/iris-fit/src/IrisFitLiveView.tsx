import { requireNativeView } from 'expo';
import type { ComponentType } from 'react';

import type { IrisFitLiveViewProps } from './IrisFitModule';

const IrisFitLiveView: ComponentType<IrisFitLiveViewProps> = requireNativeView('IrisFit');

export default IrisFitLiveView;
