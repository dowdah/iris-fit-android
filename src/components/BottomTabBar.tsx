import { useEffect, useRef, useState } from 'react';
import { BlurView } from 'expo-blur';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { I18nManager, Pressable as RNPressable, StyleSheet, Text, View } from 'react-native';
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
  disabled?: boolean;
  onSelectTab: (tab: AppTab) => void;
};

const TABS: readonly { id: AppTab; label: string }[] = [
  { id: 'shop', label: '商城' },
  { id: 'cart', label: '购物车' },
  { id: 'account', label: '我的' },
];

export default function BottomTabBar({ activeTab, cartCount, disabled, onSelectTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const startInset = I18nManager.isRTL ? insets.right : insets.left;
  const endInset = I18nManager.isRTL ? insets.left : insets.right;
  const direction = I18nManager.isRTL ? -1 : 1;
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
    if (reducedMotion) badgeScale.value = 1;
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
    transform: [{ translateX: direction * pillX.value }],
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
      style={[styles.dockAnchor, {
        paddingStart: 16 + startInset,
        paddingEnd: 16 + endInset,
        paddingBottom: Math.max(12, insets.bottom + 4),
      }]}
    >
      <View accessibilityRole="tablist" style={styles.dockShell}>
        <BlurView intensity={45} tint="light" style={StyleSheet.absoluteFill} />
        <View style={styles.glassBacking} pointerEvents="none" />

        <View
          style={styles.track}
          onLayout={({ nativeEvent }) => {
            const nextWidth = nativeEvent.layout.width;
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
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                accessibilityLabel={
                  tab.id === 'cart' && cartCount > 0
                    ? `${tab.label}，当前 ${cartCount} 件商品`
                    : tab.label
                }
                onPress={() => handlePress(tab.id)}
                style={({ pressed }) => [styles.tab, pressed && styles.tabPressed, disabled && styles.tabDisabled]}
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
                      <Text maxFontSizeMultiplier={1.4} style={[styles.badgeText, selected && styles.badgeTextSelected]}>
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
    left: 0,
    right: 0,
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
    borderColor: COLORS.line,
    padding: 5,
    elevation: 10,
  },
  glassBacking: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.glass,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  activePill: {
    position: 'absolute',
    start: 0,
    top: 0,
    bottom: 0,
    borderRadius: 26,
    backgroundColor: COLORS.ink,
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
  tabDisabled: {
    opacity: 0.6,
  },
  tabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  label: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  labelSelected: {
    color: COLORS.onStage,
    fontWeight: '700',
  },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.ink,
  },
  badgeSelected: {
    backgroundColor: COLORS.gold,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  badgeTextSelected: {
    color: COLORS.stage,
  },
});
