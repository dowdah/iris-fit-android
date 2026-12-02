import { useEffect, useRef, useState } from 'react';
import { BlurView } from 'expo-blur';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { Pressable as RNPressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppReducedMotion } from '../theme/motion';
import { COLORS, LAYOUT, SPRINGS } from '../theme/tokens';

import type { AppTab } from '../navigation';

type BottomTabBarProps = {
  activeTab: AppTab;
  cartCount: number;
  onSelectTab: (tab: AppTab) => void;
};

const TABS: readonly { id: AppTab; label: string }[] = [
  { id: 'shop', label: '商城' },
  { id: 'cart', label: '购物车' },
];

export default function BottomTabBar({ activeTab, cartCount, onSelectTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useAppReducedMotion();
  const [innerWidth, setInnerWidth] = useState(0);

  const activeIndex = Math.max(0, TABS.findIndex((tab) => tab.id === activeTab));
  const pillWidth = innerWidth > 0 ? innerWidth / TABS.length : 0;

  const pillX = useSharedValue(0);
  const badgeScale = useSharedValue(1);
  const prevCartCountRef = useRef(cartCount);
  const hasMeasuredPillRef = useRef(false);

  useEffect(() => {
    if (pillWidth <= 0) return;
    const targetX = activeIndex * pillWidth;
    if (!hasMeasuredPillRef.current || reducedMotion) {
      hasMeasuredPillRef.current = true;
      pillX.value = targetX;
    } else {
      pillX.value = withSpring(targetX, SPRINGS.snappy);
    }
  }, [activeIndex, pillWidth, reducedMotion, pillX]);

  useEffect(() => {
    if (cartCount !== prevCartCountRef.current) {
      prevCartCountRef.current = cartCount;
      if (!reducedMotion && cartCount > 0) {
        badgeScale.value = withSequence(
          withTiming(1.24, { duration: 110 }),
          withSpring(1, SPRINGS.bouncy),
        );
      }
    }
  }, [cartCount, reducedMotion, badgeScale]);

  const pillAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  const badgeAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: badgeScale.value }],
  }));

  function handlePress(tab: AppTab) {
    if (tab !== activeTab) {
      void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
    }
    onSelectTab(tab);
  }

  const badgeText = cartCount > 99 ? '99+' : String(cartCount);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dockAnchor, { paddingBottom: Math.max(12, insets.bottom + 4) }]}
    >
      <View accessibilityRole="tablist" style={styles.dockShell}>
        <BlurView intensity={45} tint="light" style={StyleSheet.absoluteFill} />
        <View style={styles.glassBacking} pointerEvents="none" />

        <View
          style={styles.track}
          onLayout={({ nativeEvent }) => {
            const nextWidth = Math.floor(nativeEvent.layout.width);
            if (nextWidth > 0 && nextWidth !== innerWidth) {
              setInnerWidth(nextWidth);
            }
          }}
        >
          {pillWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.activePill,
                { width: pillWidth },
                pillAnimatedStyle,
              ]}
            />
          )}

          {TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <RNPressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={
                  tab.id === 'cart' && cartCount > 0
                    ? `${tab.label}，当前 ${cartCount} 件商品`
                    : tab.label
                }
                onPress={() => handlePress(tab.id)}
                style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}
              >
                <View style={styles.tabInner}>
                  <Text style={[styles.label, selected && styles.labelSelected]}>
                    {tab.label}
                  </Text>
                  {tab.id === 'cart' && cartCount > 0 && (
                    <Animated.View
                      style={[
                        styles.badge,
                        selected && styles.badgeSelected,
                        badgeAnimatedStyle,
                      ]}
                    >
                      <Text style={[styles.badgeText, selected && styles.badgeTextSelected]}>
                        {badgeText}
                      </Text>
                    </Animated.View>
                  )}
                </View>
              </RNPressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dockAnchor: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 0,
    alignItems: 'center',
    zIndex: 30,
  },
  dockShell: {
    width: '100%',
    maxWidth: 460,
    minHeight: LAYOUT.floatingDockHeight,
    borderRadius: 32,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
    padding: 5,
    elevation: 10,
  },
  glassBacking: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.dockGlassBg,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  activePill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 26,
    backgroundColor: COLORS.dockPillBg,
  },
  tab: {
    flex: 1,
    minHeight: 50,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  tabPressed: {
    opacity: 0.82,
  },
  tabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.lightTextSecondary,
  },
  labelSelected: {
    color: COLORS.dockPillText,
    fontWeight: '700',
  },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lightAccent,
  },
  badgeSelected: {
    backgroundColor: COLORS.darkAccent,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  badgeTextSelected: {
    color: COLORS.darkStageBg,
  },
});
