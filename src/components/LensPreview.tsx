import { Image, StyleSheet, View } from 'react-native';

import { COLORS } from '../theme/tokens';

type LensPreviewProps = {
  textureUri: string | null;
  swatchHex: string;
  ringHex: string;
  size?: number;
  surface?: 'light' | 'dark';
};

export default function LensPreview({
  textureUri,
  swatchHex,
  ringHex,
  size = 72,
  surface = 'light',
}: LensPreviewProps) {
  const outerSize = size;
  const haloSize = Math.round(size * 0.89);
  const irisSize = Math.round(size * 0.76);
  const pupilSize = Math.round(irisSize * 0.34);
  const primaryGlint = Math.max(4, Math.round(irisSize * 0.14));
  const secondaryGlint = Math.max(2, Math.round(irisSize * 0.065));

  const outerBg = surface === 'dark' ? `${swatchHex}26` : `${swatchHex}1a`;
  const outerBorder = surface === 'dark' ? `${COLORS.darkAccent}40` : `${ringHex}33`;
  const haloBorder = surface === 'dark' ? '#FFFFFF1F' : `${ringHex}24`;

  return (
    <View
      style={[
        styles.outer,
        {
          width: outerSize,
          height: outerSize,
          borderRadius: outerSize / 2,
          borderColor: outerBorder,
          backgroundColor: outerBg,
        },
      ]}
    >
      <View
        style={[
          styles.halo,
          {
            width: haloSize,
            height: haloSize,
            borderRadius: haloSize / 2,
            borderColor: haloBorder,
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
              backgroundColor: textureUri ? '#1E242B' : swatchHex,
            },
          ]}
        >
          {textureUri ? (
            <Image
              source={{ uri: textureUri }}
              style={{ width: irisSize, height: irisSize }}
              resizeMode="contain"
            />
          ) : (
            <View
              style={{
                width: Math.round(irisSize * 0.68),
                height: Math.round(irisSize * 0.68),
                borderRadius: Math.round(irisSize * 0.34),
                backgroundColor: `${ringHex}66`,
              }}
            />
          )}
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
              styles.glintPrimary,
              {
                width: primaryGlint,
                height: primaryGlint,
                borderRadius: primaryGlint / 2,
                top: Math.round(irisSize * 0.2),
                left: Math.round(irisSize * 0.22),
              },
            ]}
          />
          <View
            style={[
              styles.glintSecondary,
              {
                width: secondaryGlint,
                height: secondaryGlint,
                borderRadius: secondaryGlint / 2,
                bottom: Math.round(irisSize * 0.26),
                right: Math.round(irisSize * 0.25),
              },
            ]}
          />
        </View>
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
  halo: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  iris: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.2,
  },
  pupil: {
    position: 'absolute',
    backgroundColor: '#0E1115',
  },
  glintPrimary: {
    position: 'absolute',
    backgroundColor: '#FFFFFFD8',
  },
  glintSecondary: {
    position: 'absolute',
    backgroundColor: '#FFFFFF7A',
  },
});
