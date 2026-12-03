import type { ReactNode } from 'react';
import type { AccessibilityRole, AccessibilityState, GestureResponderEvent, StyleProp, ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

export interface AnimationConfig {
  readonly scale?: number;
  readonly rotate?: number;
  readonly opacity?: number;
  readonly translateX?: number;
  readonly translateY?: number;
  readonly duration?: number;
  readonly useSpring?: boolean;
  readonly damping?: number;
  readonly stiffness?: number;
  readonly mass?: number;
}

export type CustomAnimation = (
  progress: SharedValue<number>,
  isPressed: SharedValue<boolean>,
) => ViewStyle;

export interface FeedbackConfig {
  haptic?: boolean;
  hapticType?: 'light' | 'medium' | 'heavy' | 'selection' | 'success' | 'warning' | 'error';
}

export interface PressableProviderProps {
  children: ReactNode;
  initialOnPress?: (event: GestureResponderEvent) => void;
  defaultPressAnimation?: AnimationConfig;
  defaultLongPressAnimation?: AnimationConfig;
  defaultFeedback?: FeedbackConfig;
  disableAnimations?: boolean;
  defaultLongPressDuration?: number;
}

export interface PressableProps {
  readonly children: ReactNode;
  readonly onPress?: (event: GestureResponderEvent) => void;
  readonly onLongPress?: (event: GestureResponderEvent) => void;
  readonly onPressIn?: (event: GestureResponderEvent) => void;
  readonly onPressOut?: (event: GestureResponderEvent) => void;
  readonly longPressDuration?: number;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly pressAnimation?: AnimationConfig;
  readonly longPressAnimation?: AnimationConfig;
  readonly customAnimation?: CustomAnimation;
  readonly feedback?: FeedbackConfig;
  readonly disableAnimations?: boolean;
  readonly skipGlobalCallback?: boolean;
  readonly testID?: string;
  readonly accessibilityLabel?: string;
  readonly accessibilityHint?: string;
  readonly accessibilityRole?: AccessibilityRole;
  readonly accessibilityState?: AccessibilityState;
  readonly hitSlop?: number | { top?: number; bottom?: number; left?: number; right?: number };
}

export interface PressableContextType {
  readonly initialOnPress?: (event: GestureResponderEvent) => void;
  readonly defaultPressAnimation?: AnimationConfig;
  readonly defaultLongPressAnimation?: AnimationConfig;
  readonly defaultFeedback?: FeedbackConfig;
  readonly disableAnimations?: boolean;
  readonly defaultLongPressDuration?: number;
}
