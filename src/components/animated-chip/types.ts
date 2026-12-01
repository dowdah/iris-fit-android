import type { ReactNode } from 'react';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';
import type { SharedValue, WithSpringConfig } from 'react-native-reanimated';

type TChipValue = string | number;

type TChipComponents = 'AnimatedChip.Item' | 'AnimatedChip.Label' | 'AnimatedChip.Badge';

interface IChipState {
  readonly selected: boolean;
  readonly value: TChipValue;
}

type TChipRenderable = ReactNode | ((state: IChipState) => ReactNode);

interface IAnimatedChipGroup {
  children: ReactNode;
  readonly value?: TChipValue;
  readonly defaultValue?: TChipValue;
  readonly onValueChange?: (value: TChipValue) => void;
  readonly gap?: number;
  readonly springConfig?: WithSpringConfig;
  readonly haptics?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}

interface IAnimatedChipItem {
  children: ReactNode;
  readonly value: TChipValue;
  readonly activeColor?: string;
  readonly inactiveColor?: string;
  readonly activeBorderColor?: string;
  readonly inactiveBorderColor?: string;
  readonly accessibilityLabel?: string;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}

interface IAnimatedChipLabel {
  children: TChipRenderable;
  readonly activeColor?: string;
  readonly inactiveColor?: string;
  readonly style?: StyleProp<TextStyle>;
}

interface IAnimatedChipBadge {
  readonly count: number | string;
}

interface IChipGroupContext {
  readonly selectedValue: TChipValue | undefined;
  readonly select: (value: TChipValue) => void;
  readonly springConfig: WithSpringConfig;
  readonly reducedMotion: boolean;
}

interface IChipItemContext {
  readonly value: TChipValue;
  readonly selected: boolean;
  readonly progress: SharedValue<number>;
}

export type {
  IAnimatedChipBadge,
  IAnimatedChipGroup,
  IAnimatedChipItem,
  IAnimatedChipLabel,
  IChipGroupContext,
  IChipItemContext,
  IChipState,
  TChipComponents,
  TChipRenderable,
  TChipValue,
};
