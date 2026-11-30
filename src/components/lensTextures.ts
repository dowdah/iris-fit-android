import type { ImageSourcePropType } from 'react-native';

import type { LensId } from '../types/catalog';

export const LENS_TEXTURES: Record<LensId, ImageSourcePropType> = {
  gray: require('../../modules/iris-fit/android/src/main/assets/irisfit/lenses/gray.png'),
  brown: require('../../modules/iris-fit/android/src/main/assets/irisfit/lenses/brown.png'),
};
