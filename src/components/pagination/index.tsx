import React, { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  interpolateColor,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics';
import { scheduleOnRN } from 'react-native-worklets';

import { useAppReducedMotion } from '../../theme/motion';
import { COLORS, LAYOUT, SPRINGS } from '../../theme/tokens';
import type { PaginationProps } from './Pagination.types';

const DEFAULT_DOT_SIZE = 8;
const DEFAULT_SLOT_WIDTH = 34;

export function Pagination({
  activeIndex,
  totalItems,
  inactiveColor = '#9BA8AE',
  activeColor = COLORS.lightAccent,
  dotSize = DEFAULT_DOT_SIZE,
  slotWidth = DEFAULT_SLOT_WIDTH,
  onIndexChange,
  containerStyle,
  style,
  ...rest
}: PaginationProps) {
  const reducedMotion = useAppReducedMotion();
  const safeTotal = Math.max(1, totalItems);
  const clampedIndex = Math.min(Math.max(activeIndex, 0), safeTotal - 1);

  const scale = useSharedValue(1);
  const animIndex = useSharedValue(clampedIndex);
  const dragIndex = useSharedValue(clampedIndex);

  useEffect(() => {
    animIndex.value = reducedMotion
      ? clampedIndex
      : withSpring(clampedIndex, SPRINGS.snappy);
    dragIndex.value = clampedIndex;
  }, [clampedIndex, reducedMotion, animIndex, dragIndex]);

  const emitIndex = useCallback(
    (next: number) => {
      const clamped = Math.min(Math.max(next, 0), safeTotal - 1);
      onIndexChange?.(clamped);
    },
    [safeTotal, onIndexChange],
  );

  const triggerHaptic = useCallback(() => {
    void impactAsync(ImpactFeedbackStyle.Medium).catch(() => {});
  }, []);

  const panGesture = Gesture.Pan()
    .minDistance(6)
    .onStart(() => {
      if (!reducedMotion) {
        scale.value = withTiming(1.08, { duration: 130 });
      }
    })
    .onUpdate((e) => {
      const next = Math.min(Math.max(Math.floor(e.x / slotWidth), 0), safeTotal - 1);
      if (next !== dragIndex.value) {
        dragIndex.value = next;
        scheduleOnRN(triggerHaptic);
        scheduleOnRN(emitIndex, next);
      }
    })
    .onFinalize(() => {
      if (!reducedMotion) {
        scale.value = withTiming(1, { duration: 130 });
      }
    });

  const barStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View style={[styles.outer, barStyle, style]} {...rest}>
        <View style={[styles.track, containerStyle]}>
          {Array.from({ length: safeTotal }, (_, index) => (
            <DotItem
              key={`page-dot-${index}`}
              index={index}
              active={index === clampedIndex}
              animIndex={animIndex}
              dotSize={dotSize}
              slotWidth={slotWidth}
              activeColor={activeColor}
              inactiveColor={inactiveColor}
              reducedMotion={reducedMotion}
              onPress={() => {
                if (index !== clampedIndex) {
                  void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
                  emitIndex(index);
                }
              }}
            />
          ))}
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

function DotItem({
  index,
  active,
  animIndex,
  dotSize,
  slotWidth,
  activeColor,
  inactiveColor,
  reducedMotion,
  onPress,
}: {
  index: number;
  active: boolean;
  animIndex: SharedValue<number>;
  dotSize: number;
  slotWidth: number;
  activeColor: string;
  inactiveColor: string;
  reducedMotion: boolean;
  onPress: () => void;
}) {
  const dotStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return {
        width: active ? dotSize * 2.6 : dotSize,
        backgroundColor: active ? activeColor : inactiveColor,
      };
    }

    const width = interpolate(
      animIndex.value,
      [index - 1, index, index + 1],
      [dotSize, dotSize * 2.6, dotSize],
      'clamp',
    );
    const backgroundColor = interpolateColor(
      animIndex.value,
      [index - 1, index, index + 1],
      [inactiveColor, activeColor, inactiveColor],
    );
    return {
      width,
      backgroundColor,
    };
  }, [index, active, dotSize, activeColor, inactiveColor, reducedMotion]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`切换到第 ${index + 1} 张推荐`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      hitSlop={4}
      style={[styles.slot, { width: slotWidth, minHeight: LAYOUT.minTouchTarget }]}
    >
      <Animated.View
        style={[
          styles.dot,
          { height: dotSize, borderRadius: dotSize / 2 },
          dotStyle,
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outer: {
    alignSelf: 'center',
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderRadius: 999,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    minWidth: 8,
  },
});

export { Pagination as default };
export type { PaginationProps } from './Pagination.types';
