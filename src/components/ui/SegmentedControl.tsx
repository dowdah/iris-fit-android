import { useEffect, useState } from 'react';
import { I18nManager, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { Pressable } from '../pressable';
import { useAppReducedMotion } from '../../theme/motion';
import { COLORS, CONTROL, RADIUS, SPACE, SPRINGS, TYPE } from '../../theme/tokens';

export type SegmentedOption = { id: string; label: string };

type SegmentedControlProps = {
  options: readonly SegmentedOption[];
  value: string;
  onChange: (id: string) => void;
  accessibilityLabel?: string;
  disabled?: boolean;
};

export default function SegmentedControl({
  options, value, onChange, accessibilityLabel, disabled,
}: SegmentedControlProps) {
  const reducedMotion = useAppReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((option) => option.id === value));
  const itemWidth = width > 0 ? width / options.length : 0;
  const x = useSharedValue(0);
  const direction = I18nManager.isRTL ? -1 : 1;

  useEffect(() => {
    const target = index * itemWidth;
    if (!itemWidth) return;
    x.value = reducedMotion ? target : withSpring(target, SPRINGS.snappy);
  }, [index, itemWidth, reducedMotion, x]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: direction * x.value }],
  }));

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={styles.track}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width - 6)}
    >
      {itemWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[styles.pill, { width: itemWidth }, pillStyle]}
        />
      )}
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="tab"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            feedback={{ haptic: true, hapticType: 'selection' }}
            pressAnimation={{ scale: 0.98, useSpring: true }}
            onPress={() => {
              if (!selected) onChange(option.id);
            }}
            style={styles.item}
          >
            <Text numberOfLines={1} style={[styles.label, selected && styles.labelSelected]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: RADIUS.control,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  pill: {
    position: 'absolute',
    start: 3,
    top: 3,
    bottom: 3,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.stage,
  },
  item: {
    flex: 1,
    minHeight: CONTROL.md,
    paddingHorizontal: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...TYPE.bodyStrong,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  labelSelected: { color: COLORS.onStage },
});