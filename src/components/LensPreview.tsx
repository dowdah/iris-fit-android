import { Image, StyleSheet, View } from 'react-native';

import type { LensId } from '../types/catalog';
import { LENS_TEXTURES } from './lensTextures';

type LensPreviewProps = {
  lensId: LensId;
  swatchHex: string;
  ringHex: string;
  size?: number;
};

export default function LensPreview({ lensId, swatchHex, ringHex, size = 72 }: LensPreviewProps) {
  const outerSize = size;
  const irisSize = Math.round(size * 0.78);
  const pupilSize = Math.round(irisSize * 0.34);
  const glintSize = Math.max(4, Math.round(irisSize * 0.13));

  return (
    <View
      style={[
        styles.outer,
        {
          width: outerSize,
          height: outerSize,
          borderRadius: outerSize / 2,
          borderColor: `${ringHex}33`,
          backgroundColor: `${swatchHex}1a`,
        },
      ]}
    >
      <View
        style={[
          styles.iris,
          {
            width: irisSize,
            height: irisSize,
            borderRadius: irisSize / 2,
            borderColor: ringHex,
          },
        ]}
      >
        <Image
          source={LENS_TEXTURES[lensId]}
          style={{ width: irisSize, height: irisSize }}
          resizeMode="contain"
        />
        <View
          style={[
            styles.pupil,
            {
              width: pupilSize,
              height: pupilSize,
              borderRadius: pupilSize / 2,
            },
          ]}
        />
        <View
          style={[
            styles.glint,
            {
              width: glintSize,
              height: glintSize,
              borderRadius: glintSize / 2,
              top: Math.round(irisSize * 0.22),
              left: Math.round(irisSize * 0.24),
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  iris: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#252a30',
    borderWidth: 1,
  },
  pupil: {
    position: 'absolute',
    backgroundColor: '#121518',
  },
  glint: {
    position: 'absolute',
    backgroundColor: '#ffffffc8',
  },
});
