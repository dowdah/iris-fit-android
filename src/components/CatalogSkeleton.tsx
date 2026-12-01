import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useAppReducedMotion } from '../theme/motion';
import { COLORS, LAYOUT } from '../theme/tokens';

export default function CatalogSkeleton() {
  const reducedMotion = useAppReducedMotion();
  const pulse = useSharedValue(0.62);

  useEffect(() => {
    if (reducedMotion) {
      pulse.value = 0.72;
      return;
    }
    pulse.value = withRepeat(
      withTiming(1, { duration: 920, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [pulse, reducedMotion]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
  }));

  return (
    <View style={styles.root} accessibilityLabel="正在同步云端商品目录">
      <Animated.View style={[styles.heroCard, pulseStyle]}>
        <View style={styles.heroTopRow}>
          <View style={[styles.darkBlock, styles.badgeBlock]} />
          <View style={[styles.darkBlock, styles.shortTextBlock]} />
        </View>
        <View style={styles.heroOrbit} />
        <View style={styles.heroFooter}>
          <View style={styles.heroFooterLeft}>
            <View style={[styles.darkBlock, styles.titleBlock]} />
            <View style={[styles.darkBlock, styles.subtitleBlock]} />
          </View>
          <View style={[styles.darkAccentBlock, styles.ctaBlock]} />
        </View>
      </Animated.View>

      <Animated.View style={[styles.chipsRow, pulseStyle]}>
        <View style={[styles.chipBlock, styles.chipActive]} />
        <View style={[styles.chipBlock, styles.chipMedium]} />
        <View style={[styles.chipBlock, styles.chipWide]} />
      </Animated.View>

      {[0, 1, 2].map((index) => (
        <Animated.View key={index} style={[styles.productCard, pulseStyle]}>
          <View style={styles.swatchCircle} />
          <View style={styles.cardBody}>
            <View style={[styles.lightBlock, styles.cardTitle]} />
            <View style={[styles.lightBlock, styles.cardSubtitle]} />
            <View style={styles.tagRow}>
              <View style={[styles.lightBlock, styles.tagPill]} />
              <View style={[styles.lightBlock, styles.tagPill]} />
            </View>
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingHorizontal: 16,
    gap: 16,
  },
  heroCard: {
    borderRadius: 24,
    backgroundColor: COLORS.darkStageBg,
    borderWidth: 1,
    borderColor: COLORS.darkCardBorder,
    padding: 18,
    gap: 18,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  darkBlock: {
    borderRadius: 8,
    backgroundColor: COLORS.darkCardBg,
  },
  darkAccentBlock: {
    borderRadius: 14,
    backgroundColor: COLORS.darkAccentSurface,
  },
  badgeBlock: {
    width: 64,
    height: 24,
    borderRadius: 12,
  },
  shortTextBlock: {
    width: 82,
    height: 16,
  },
  heroOrbit: {
    alignSelf: 'center',
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: COLORS.darkCardBg,
    borderWidth: 2,
    borderColor: COLORS.darkCardBorder,
  },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroFooterLeft: {
    flex: 1,
    gap: 8,
  },
  titleBlock: {
    width: '68%',
    height: 20,
  },
  subtitleBlock: {
    width: '92%',
    height: 14,
  },
  ctaBlock: {
    width: 92,
    height: 44,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  chipBlock: {
    height: LAYOUT.minTouchTarget,
    borderRadius: LAYOUT.minTouchTarget / 2,
  },
  chipActive: {
    width: 88,
    backgroundColor: COLORS.darkStageBg,
  },
  chipMedium: {
    width: 106,
    backgroundColor: COLORS.lightCardBg,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  chipWide: {
    width: 118,
    backgroundColor: COLORS.lightCardBg,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.lightCardBg,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
    padding: 14,
  },
  swatchCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: COLORS.lightSurfaceMuted,
  },
  cardBody: {
    flex: 1,
    gap: 8,
  },
  cardTitle: {
    width: '56%',
    height: 18,
  },
  cardSubtitle: {
    width: '84%',
    height: 14,
  },
  tagRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tagPill: {
    width: 68,
    height: 22,
  },
  lightBlock: {
    borderRadius: 8,
    backgroundColor: COLORS.lightSurfaceMuted,
  },
});
