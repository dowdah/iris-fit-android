import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  Pressable as RNPressable,
  type GestureResponderEvent,
} from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import type {
  AnimationConfig,
  PressableContextType,
  PressableProps,
  PressableProviderProps,
} from './types';

const AnimatedPressable = Animated.createAnimatedComponent(RNPressable);

const PressableContext = createContext<PressableContextType | undefined>(undefined);

export const usePressableContext = (): PressableContextType => {
  const context = useContext(PressableContext);
  if (!context) {
    return { defaultLongPressDuration: 500 };
  }
  return context;
};

export const PressableProvider = React.memo<PressableProviderProps>(
  ({
    children,
    initialOnPress,
    defaultPressAnimation,
    defaultLongPressAnimation,
    defaultFeedback,
    disableAnimations = false,
    defaultLongPressDuration = 500,
  }) => {
    const contextValue = useMemo<PressableContextType>(
      () => ({
        initialOnPress,
        defaultPressAnimation,
        defaultLongPressAnimation,
        defaultFeedback,
        disableAnimations,
        defaultLongPressDuration,
      }),
      [
        initialOnPress,
        defaultPressAnimation,
        defaultLongPressAnimation,
        defaultFeedback,
        disableAnimations,
        defaultLongPressDuration,
      ],
    );

    return (
      <PressableContext.Provider value={contextValue}>
        {children}
      </PressableContext.Provider>
    );
  },
);

export const Pressable = React.memo<PressableProps>(
  ({
    children,
    onPress,
    onLongPress,
    onPressIn,
    onPressOut,
    longPressDuration,
    disabled = false,
    style,
    pressAnimation,
    longPressAnimation,
    customAnimation,
    feedback,
    disableAnimations = false,
    skipGlobalCallback = false,
    testID,
    accessibilityLabel,
    accessibilityHint,
    accessibilityRole = 'button',
    accessibilityState,
    hitSlop,
  }) => {
    const context = usePressableContext();

    const isPressed = useSharedValue(false);
    const isLongPressed = useSharedValue(false);
    const progress = useSharedValue(0);
    const longPressProgress = useSharedValue(0);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const finalPressAnimation = useMemo<AnimationConfig>(
      () => ({
        scale: 0.96,
        opacity: 0.92,
        rotate: 0,
        translateX: 0,
        translateY: 0,
        duration: 140,
        useSpring: true,
        damping: 20,
        stiffness: 320,
        mass: 0.8,
        ...context.defaultPressAnimation,
        ...pressAnimation,
      }),
      [context.defaultPressAnimation, pressAnimation],
    );

    const finalLongPressAnimation = useMemo<AnimationConfig>(
      () => ({
        scale: 0.92,
        opacity: 0.85,
        rotate: 0,
        translateX: 0,
        translateY: 0,
        duration: 180,
        useSpring: true,
        damping: 16,
        stiffness: 240,
        mass: 0.85,
        ...context.defaultLongPressAnimation,
        ...longPressAnimation,
      }),
      [context.defaultLongPressAnimation, longPressAnimation],
    );

    const finalFeedback = useMemo(
      () => ({
        haptic: false,
        hapticType: 'light' as const,
        ...context.defaultFeedback,
        ...feedback,
      }),
      [context.defaultFeedback, feedback],
    );

    const finalLongPressDuration =
      longPressDuration ?? context.defaultLongPressDuration ?? 500;
    const animationsDisabled = Boolean(disableAnimations || context.disableAnimations);

    const triggerHaptic = useCallback(() => {
      if (!finalFeedback.haptic || disabled) return;
      switch (finalFeedback.hapticType) {
        case 'light':
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          break;
        case 'medium':
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          break;
        case 'heavy':
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
          break;
        case 'selection':
          void Haptics.selectionAsync().catch(() => {});
          break;
        case 'success':
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          break;
        case 'warning':
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          break;
        case 'error':
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          break;
      }
    }, [finalFeedback.haptic, finalFeedback.hapticType, disabled]);

    const animateValue = useCallback(
      (value: number, config: AnimationConfig) => {
        if (animationsDisabled) {
          return withTiming(value, { duration: 90 });
        }
        if (config.useSpring) {
          return withSpring(value, {
            damping: config.damping,
            stiffness: config.stiffness,
            mass: config.mass ?? 0.8,
          });
        }
        return withTiming(value, { duration: config.duration });
      },
      [animationsDisabled],
    );

    const handlePressIn = useCallback(
      (event: GestureResponderEvent) => {
        if (disabled) return;
        isPressed.value = true;
        progress.value = animateValue(1, finalPressAnimation);
        triggerHaptic();

        if (!skipGlobalCallback && context.initialOnPress) {
          context.initialOnPress(event);
        }

        if (onLongPress) {
          longPressTimerRef.current = setTimeout(() => {
            isLongPressed.value = true;
            longPressProgress.value = animateValue(1, finalLongPressAnimation);
            onLongPress(event);
          }, finalLongPressDuration);
        }

        onPressIn?.(event);
      },
      [
        disabled,
        isPressed,
        isLongPressed,
        progress,
        longPressProgress,
        triggerHaptic,
        skipGlobalCallback,
        context.initialOnPress,
        onLongPress,
        finalLongPressDuration,
        onPressIn,
        animateValue,
        finalPressAnimation,
        finalLongPressAnimation,
      ],
    );

    const handlePressOut = useCallback(
      (event: GestureResponderEvent) => {
        isPressed.value = false;
        isLongPressed.value = false;
        progress.value = animateValue(0, finalPressAnimation);
        longPressProgress.value = animateValue(0, finalLongPressAnimation);

        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }

        if (disabled) return;
        onPressOut?.(event);
      },
      [
        disabled,
        isPressed,
        isLongPressed,
        progress,
        longPressProgress,
        onPressOut,
        animateValue,
        finalPressAnimation,
        finalLongPressAnimation,
      ],
    );

    useEffect(() => {
      if (!disabled) return;
      isPressed.value = false;
      isLongPressed.value = false;
      progress.value = animateValue(0, finalPressAnimation);
      longPressProgress.value = animateValue(0, finalLongPressAnimation);
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }, [
      disabled,
      isPressed,
      isLongPressed,
      progress,
      longPressProgress,
      animateValue,
      finalPressAnimation,
      finalLongPressAnimation,
    ]);

    const handlePress = useCallback(
      (event: GestureResponderEvent) => {
        if (disabled) return;
        onPress?.(event);
      },
      [disabled, onPress],
    );

    useEffect(() => {
      return () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
        }
      };
    }, []);

    const animatedStyle = useAnimatedStyle(() => {
      if (customAnimation && !animationsDisabled) {
        return customAnimation(progress, isPressed);
      }

      const activeAnimation = isLongPressed.value
        ? finalLongPressAnimation
        : finalPressAnimation;
      const activeProgress = isLongPressed.value
        ? longPressProgress.value
        : progress.value;

      const opacity = interpolate(
        activeProgress,
        [0, 1],
        [1, activeAnimation.opacity ?? 0.9],
      );

      if (animationsDisabled) {
        return { opacity };
      }

      const scale = interpolate(activeProgress, [0, 1], [1, activeAnimation.scale ?? 1]);
      const rotate = interpolate(activeProgress, [0, 1], [0, activeAnimation.rotate ?? 0]);
      const translateX = interpolate(activeProgress, [0, 1], [0, activeAnimation.translateX ?? 0]);
      const translateY = interpolate(activeProgress, [0, 1], [0, activeAnimation.translateY ?? 0]);

      return {
        transform: [
          { scale },
          { rotate: `${rotate}deg` },
          { translateX },
          { translateY },
        ],
        opacity,
      };
    });

    return (
      <AnimatedPressable
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        disabled={disabled}
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityRole={accessibilityRole}
        accessibilityState={accessibilityState}
        hitSlop={hitSlop}
        style={[style, animatedStyle]}
      >
        {children}
      </AnimatedPressable>
    );
  },
);

export type { AnimationConfig, PressableProps, PressableProviderProps, FeedbackConfig } from './types';
