import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics';

import { useAppReducedMotion } from '../../theme/motion';
import {
  ACTIVE_SCALE,
  CHIP_HEIGHT,
  CHIP_PADDING_X,
  CHIP_THEME,
  DEFAULT_SPRING,
  GROUP_GAP,
  PRESS_SCALE,
  PRESS_SPRING,
} from './const';
import { ChipGroupContext, ChipItemContext, useChipGroup, useChipItem } from './context';
import type {
  IAnimatedChipBadge,
  IAnimatedChipGroup,
  IAnimatedChipItem,
  IAnimatedChipLabel,
  IChipState,
  TChipRenderable,
  TChipValue,
} from './types';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const renderChildren = (children: TChipRenderable, state: IChipState): React.ReactNode =>
  typeof children === 'function' ? children(state) : children;

const AnimatedChipGroup: React.FC<IAnimatedChipGroup> = ({
  children,
  value,
  defaultValue,
  onValueChange,
  gap = GROUP_GAP,
  springConfig = DEFAULT_SPRING,
  haptics = true,
  style,
}) => {
  const reducedMotion = useAppReducedMotion();
  const [uncontrolled, setUncontrolled] = useState<TChipValue | undefined>(defaultValue);
  const isControlled = value !== undefined;
  const selectedValue = isControlled ? value : uncontrolled;

  const select = useCallback(
    (next: TChipValue) => {
      if (next === selectedValue) return;
      if (haptics && Platform.OS !== 'web') {
        void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
      }
      if (!isControlled) setUncontrolled(next);
      onValueChange?.(next);
    },
    [selectedValue, haptics, isControlled, onValueChange],
  );

  const ctx = useMemo(
    () => ({
      selectedValue,
      select,
      springConfig,
      reducedMotion,
    }),
    [selectedValue, select, springConfig, reducedMotion],
  );

  return (
    <ChipGroupContext.Provider value={ctx}>
      <View style={[styles.group, { gap }, style]} accessibilityRole="tablist">
        {children}
      </View>
    </ChipGroupContext.Provider>
  );
};

const AnimatedChipItem: React.FC<IAnimatedChipItem> = ({
  children,
  value,
  activeColor = CHIP_THEME.activeBg,
  inactiveColor = CHIP_THEME.inactiveBg,
  activeBorderColor = CHIP_THEME.activeBorder,
  inactiveBorderColor = CHIP_THEME.inactiveBorder,
  accessibilityLabel,
  disabled = false,
  style,
}) => {
  const { selectedValue, select, springConfig, reducedMotion } =
    useChipGroup('AnimatedChip.Item');

  const selected = selectedValue === value;
  const progress = useSharedValue<number>(selected ? 1 : 0);
  const pressed = useSharedValue<number>(0);

  useEffect(() => {
    progress.value = reducedMotion
      ? selected
        ? 1
        : 0
      : withSpring(selected ? 1 : 0, springConfig);
  }, [selected, springConfig, progress, reducedMotion]);

  useEffect(() => {
    if (disabled) pressed.value = 0;
  }, [disabled, pressed]);

  const chipStyle = useAnimatedStyle<
    Pick<ViewStyle, 'backgroundColor' | 'borderColor' | 'transform'>
  >(() => {
    const selectionScale = reducedMotion
      ? 1
      : interpolate(progress.value, [0, 1], [1, ACTIVE_SCALE]);
    const pressFactor = reducedMotion
      ? 1
      : interpolate(pressed.value, [0, 1], [1, PRESS_SCALE]);

    return {
      backgroundColor: interpolateColor(progress.value, [0, 1], [inactiveColor, activeColor]),
      borderColor: interpolateColor(
        progress.value,
        [0, 1],
        [inactiveBorderColor, activeBorderColor],
      ),
      transform: [{ scale: selectionScale * pressFactor }],
    };
  });

  const ctx = useMemo(
    () => ({ value, selected, progress }),
    [value, selected, progress],
  );

  return (
    <ChipItemContext.Provider value={ctx}>
      <AnimatedPressable
        onPress={() => select(value)}
        onPressIn={() => {
          if (!disabled && !reducedMotion) {
            pressed.value = withSpring(1, PRESS_SPRING);
          }
        }}
        onPressOut={() => {
          pressed.value = reducedMotion ? 0 : withSpring(0, PRESS_SPRING);
        }}
        disabled={disabled}
        accessibilityRole="tab"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected, disabled }}
        style={[styles.chip, disabled && styles.disabled, chipStyle, style]}
      >
        {children}
      </AnimatedPressable>
    </ChipItemContext.Provider>
  );
};

const AnimatedChipLabel: React.FC<IAnimatedChipLabel> = ({
  children,
  activeColor = CHIP_THEME.activeLabel,
  inactiveColor = CHIP_THEME.inactiveLabel,
  style,
}) => {
  const { selected, value, progress } = useChipItem('AnimatedChip.Label');

  const labelColorStyle = useAnimatedStyle<Pick<TextStyle, 'color'>>(() => ({
    color: interpolateColor(progress.value, [0, 1], [inactiveColor, activeColor]),
  }));

  const content = renderChildren(children, { selected, value });

  return typeof content === 'string' || typeof content === 'number' ? (
    <Animated.Text style={[styles.label, selected && styles.labelActive, labelColorStyle, style]} numberOfLines={1}>
      {content}
    </Animated.Text>
  ) : (
    <View style={styles.customLabel}>{content}</View>
  );
};

const AnimatedChipBadge: React.FC<IAnimatedChipBadge> = ({ count }) => {
  const { progress } = useChipItem('AnimatedChip.Badge');

  const badgeStyle = useAnimatedStyle<Pick<ViewStyle, 'backgroundColor'>>(() => ({
    backgroundColor: interpolateColor(
      progress.value,
      [0, 1],
      [CHIP_THEME.inactiveBadgeBg, CHIP_THEME.activeBadgeBg],
    ),
  }));

  const badgeTextStyle = useAnimatedStyle<Pick<TextStyle, 'color'>>(() => ({
    color: interpolateColor(
      progress.value,
      [0, 1],
      [CHIP_THEME.inactiveBadgeText, CHIP_THEME.activeBadgeText],
    ),
  }));

  return (
    <Animated.View style={[styles.badge, badgeStyle]}>
      <Animated.Text style={[styles.badgeText, badgeTextStyle]}>{count}</Animated.Text>
    </Animated.View>
  );
};

const AnimatedChip = Object.assign(AnimatedChipGroup, {
  Group: AnimatedChipGroup,
  Root: AnimatedChipGroup,
  Item: AnimatedChipItem,
  Label: AnimatedChipLabel,
  Badge: AnimatedChipBadge,
});

export {
  AnimatedChip,
  AnimatedChipBadge,
  AnimatedChipGroup,
  AnimatedChipItem,
  AnimatedChipLabel,
  useChipItem,
};

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  chip: {
    minHeight: CHIP_HEIGHT,
    borderRadius: CHIP_HEIGHT / 2,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: CHIP_PADDING_X,
    gap: 8,
  },
  disabled: {
    opacity: 0.4,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  labelActive: {
    fontWeight: '800',
  },
  customLabel: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
});
