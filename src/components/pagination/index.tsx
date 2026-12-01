import React, { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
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
import { Pressable as FeedbackPressable } from '../pressable';
import type { PaginationProps } from './Pagination.types';

const DEFAULT_DOT_SIZE = 8;
const TRACK_PADDING = 6;

export function Pagination({
  activeIndex,
  totalItems,
  inactiveColor = '#9BA8AE',
  activeColor = COLORS.lightAccent,
  dotSize = DEFAULT_DOT_SIZE,
  slotWidth: requestedSlotWidth = LAYOUT.minTouchTarget,
  availableWidth = Infinity,
  itemLabels,
  onIndexChange,
  containerStyle,
  style,
  ...rest
}: PaginationProps) {
  const reducedMotion = useAppReducedMotion();
  const safeTotal = Math.max(1, totalItems);
  const slotWidth = Math.max(requestedSlotWidth, LAYOUT.minTouchTarget);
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
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .onStart(() => {
      if (!reducedMotion) {
        scale.value = withTiming(1.08, { duration: 130 });
      }
    })
    .onUpdate((e) => {
      const next = Math.min(Math.max(Math.floor((e.x - TRACK_PADDING) / slotWidth), 0), safeTotal - 1);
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

  if (slotWidth * safeTotal + 2 * TRACK_PADDING > availableWidth) {
    return (
      <View style={[styles.stepControls, style]} {...rest}>
        <FeedbackPressable
          accessibilityRole="button"
          disabled={clampedIndex === 0}
          onPress={() => emitIndex(clampedIndex - 1)}
          style={styles.stepControl}
        >
          <Text style={styles.stepLabel}>上一款</Text>
        </FeedbackPressable>
        <Text
          accessibilityLiveRegion="polite"
          accessibilityLabel={`第 ${clampedIndex + 1} 款，共 ${safeTotal} 款${itemLabels?.[clampedIndex] ? `，${itemLabels[clampedIndex]}` : ''}`}
          style={styles.stepLabel}
        >
          {clampedIndex + 1} / {safeTotal}
        </Text>
        <FeedbackPressable
          accessibilityRole="button"
          disabled={clampedIndex === safeTotal - 1}
          onPress={() => emitIndex(clampedIndex + 1)}
          style={styles.stepControl}
        >
          <Text style={styles.stepLabel}>下一款</Text>
        </FeedbackPressable>
      </View>
    );
  }

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View style={[styles.outer, barStyle, style]} {...rest}>
        <View style={[styles.track, containerStyle]}>
          {Array.from({ length: safeTotal }, (_, index) => (
            <DotItem
              key={`page-dot-${index}`}
              index={index}
              label={itemLabels?.[index]}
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
  label,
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
  label?: string;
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
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`第 ${index + 1} 款推荐${label ? `，${label}` : ''}`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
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
    paddingHorizontal: TRACK_PADDING,
    borderRadius: 999,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepControls: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
  },
  stepControl: {
    minHeight: LAYOUT.minTouchTarget, minWidth: LAYOUT.minTouchTarget,
    paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center',
  },
  stepLabel: { color: COLORS.lightTextPrimary, fontSize: 13, fontWeight: '600' },
  dot: {
    minWidth: 8,
  },
});

export { Pagination as default };
export type { PaginationProps } from './Pagination.types';
