import type { SharedValue } from 'react-native-reanimated';

import type { EyeBounds, TryOnPhoto } from '../../modules/iris-fit/src/IrisFitModule';
import PhotoWipe from './PhotoWipe';

type PhotoCompareProps = {
  photo: TryOnPhoto;
  crop: EyeBounds | null;
  maxHeight: number;
  split: SharedValue<number>;
  animateReveal: boolean;
  active: boolean;
  onImagesSettled: (resultId: string, loaded: boolean) => void;
};

export default function PhotoCompare({
  photo, crop, maxHeight, split, animateReveal, active, onImagesSettled,
}: PhotoCompareProps) {
  return (
    <PhotoWipe
      photo={photo}
      crop={crop}
      maxHeight={maxHeight}
      split={split}
      animateReveal={animateReveal}
      active={active}
      before={{ uri: photo.originalUri, label: '原图' }}
      after={{ uri: photo.previewUri, label: '试戴' }}
      onImagesSettled={(loaded) => onImagesSettled(photo.resultId, loaded)}
      accessibilityLabel="原图与试戴对比"
      accessibilityHint="增减可调整原图所占比例"
      testID="photo-compare"
      sliderTestID="photo-compare-slider"
    />
  );
}
