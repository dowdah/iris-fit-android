import React, { memo, useCallback, useEffect } from "react";
import {
  Dimensions,
  StyleSheet,
  TouchableOpacity,
  type ViewStyle,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  useAnimatedProps,
  withSequence,
  Easing,
} from "react-native-reanimated";
import { SegmentedControlPresets, SHADOW } from "./presets";
import type { ISegmentedControl } from "./types";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import { BlurView, type BlurViewProps } from "expo-blur";
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics";
import { scheduleOnRN } from "react-native-worklets";
import { useAppReducedMotion } from "../../theme/motion";

const AnimatedBlurView = Animated.createAnimatedComponent(BlurView);

const DEFAULT_WIDTH = Dimensions.get("screen").width - 32;

const SegmentedControl: React.FC<ISegmentedControl> &
  React.FunctionComponent<ISegmentedControl> = ({
  children,
  onChange,
  currentIndex,
  preset = "ios",
  segmentedControlBackgroundColor,
  activeSegmentBackgroundColor,
  paddingVertical = 12,
  dividerColor,
  borderRadius = 8,
  disableScaleEffect = false,
  width = DEFAULT_WIDTH,
}: ISegmentedControl):
  | (React.ReactNode & React.JSX.Element & React.ReactElement)
  | null => {
  const reducedMotion = useAppReducedMotion();
  const theme = SegmentedControlPresets[preset];
  const finalSegmentedControlBackgroundColor =
    segmentedControlBackgroundColor ?? theme.segmentedControlBackgroundColor;
  const finalActiveSegmentBackgroundColor =
    activeSegmentBackgroundColor ?? theme.activeSegmentBackgroundColor;
  const finalDividerColor = dividerColor ?? theme.dividerColor;

  const childrenArray = React.Children.toArray(children);
  const tabsCount = childrenArray.length;

  const translateValue = (width - 4) / tabsCount;

  const tabTranslate = useSharedValue<number>(currentIndex * translateValue);
  const blurAmount = useSharedValue<number>(0);
  const isDragging = useSharedValue<boolean>(false);
  const dragStartIndex = useSharedValue(currentIndex);
  const dragIndex = useSharedValue(currentIndex);

  const activeScale = useSharedValue(1);

  const triggerBlur = useCallback(() => {
    if (reducedMotion) return;
    blurAmount.value = withSequence<number>(
      withTiming<number>(6, {
        duration: 220,
        easing: Easing.inOut(Easing.ease),
      }),
      withTiming<number>(0, {
        duration: 220,
        easing: Easing.inOut(Easing.ease),
      }),
    );
  }, [reducedMotion]);

  const triggerTapScale = useCallback(() => {
    if (disableScaleEffect || reducedMotion) return;
    activeScale.value = withSequence<number>(
      withTiming<number>(1.05, { duration: 140 }),
      withSpring<number>(1, { stiffness: 260, damping: 16, mass: 0.75 }),
    );
  }, [disableScaleEffect, reducedMotion]);
  const triggerHaptic = useCallback((style: ImpactFeedbackStyle) => {
    void impactAsync(style).catch(() => {});
  }, []);

  const memoizedTabPressCallback = useCallback(
    (index: number) => {
      onChange(index);
      if (!isDragging.value) {
        triggerBlur();
        triggerTapScale();
        triggerHaptic(ImpactFeedbackStyle.Medium);
      }
    },
    [onChange, triggerBlur, triggerTapScale, triggerHaptic],
  );

  useEffect(() => {
    const targetX = currentIndex * translateValue;
    tabTranslate.value = reducedMotion
      ? targetX
      : withSpring<number>(targetX, {
          stiffness: 260,
          damping: 22,
          mass: 0.85,
        });
  }, [currentIndex, translateValue, reducedMotion]);

  const animatedTabStyle = useAnimatedStyle<
    Partial<Pick<ViewStyle, "transform">>
  >(() => {
    return {
      transform: [
        { translateX: tabTranslate.value },
        { scale: activeScale.value },
      ],
    };
  });

  const animatedBlurViewProps = useAnimatedProps<
    Required<Pick<BlurViewProps, "intensity">>
  >(() => {
    return {
      intensity: blurAmount.value,
    };
  });

  const panGesture = Gesture.Pan()
    .activeOffsetX([-10, 10])
    .failOffsetY([-10, 10])

    .onStart(() => {
      isDragging.value = true;
      dragStartIndex.value = currentIndex;
      dragIndex.value = currentIndex;
      if (disableScaleEffect || reducedMotion) return;
      activeScale.value = withSpring<number>(1.04, {
        stiffness: 280,
        damping: 18,
      });
      scheduleOnRN(triggerHaptic, ImpactFeedbackStyle.Medium);
    })
    .onUpdate((event) => {
      const tabWidth = (width - 4) / tabsCount;
      const rawIndex = Math.floor(event.x / tabWidth);
      const newIndex = Math.max(0, Math.min(tabsCount - 1, rawIndex));

      if (newIndex !== dragIndex.value) {
        dragIndex.value = newIndex;
        scheduleOnRN(onChange, newIndex);
        scheduleOnRN(triggerHaptic, ImpactFeedbackStyle.Rigid);
      }
    })
    .onEnd(() => {
      isDragging.value = false;
      activeScale.value = withSpring<number>(1, {
        stiffness: 200,
        damping: 20,
      });
      if (dragIndex.value !== dragStartIndex.value) {
        scheduleOnRN(triggerBlur);
        scheduleOnRN(triggerHaptic, ImpactFeedbackStyle.Medium);
      }
    })
    .onFinalize(() => {
      isDragging.value = false;
      activeScale.value = withSpring(1, { stiffness: 200, damping: 20 });
    });

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        accessibilityRole="tablist"
        style={[
          styles.segmentedControlWrapper,
          {
            width,
            backgroundColor: finalSegmentedControlBackgroundColor,
            paddingVertical: paddingVertical,
            borderRadius,
          },
        ]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              width: (width - 4) / tabsCount,
              marginVertical: 2,
              marginHorizontal: 2,
              backgroundColor: finalActiveSegmentBackgroundColor,
              borderRadius,
              ...SHADOW,
            },
            animatedTabStyle,
          ]}
          pointerEvents="none"
        />

        {childrenArray.map<React.ReactNode>((child, index) => {
          const showDivider = index < tabsCount - 1;

          return (
            <React.Fragment key={index}>
              <TouchableOpacity
                accessibilityRole="tab"
                accessibilityState={{ selected: index === currentIndex }}
                style={[styles.textWrapper]}
                onPress={() => memoizedTabPressCallback(index)}
                activeOpacity={0.7}
              >
                {child}
              </TouchableOpacity>

              {showDivider && (
                <AnimatedDivider
                  currentIndex={currentIndex}
                  dividerIndex={index}
                  color={finalDividerColor}
                />
              )}
            </React.Fragment>
          );
        })}

        <AnimatedBlurView
          style={[
            StyleSheet.absoluteFill,
            {
              overflow: "hidden",
              borderRadius,
            },
          ]}
          animatedProps={animatedBlurViewProps}
          tint="default"
          pointerEvents="none"
        />
      </Animated.View>
    </GestureDetector>
  );
};

const AnimatedDivider: React.FC<{
  currentIndex: number;
  dividerIndex: number;
  color: string;
}> = ({ currentIndex, dividerIndex, color }) => {
  const opacity = useSharedValue(1);

  useEffect(() => {
    const shouldFadeOut =
      dividerIndex === currentIndex || dividerIndex === currentIndex - 1;

    opacity.value = withTiming(shouldFadeOut ? 0 : 1, {
      duration: 200,
    });
  }, [currentIndex, dividerIndex]);

  const animatedDividerStyle = useAnimatedStyle(() => {
    return {
      opacity: opacity.value,
    };
  });

  return (
    <Animated.View
      style={[styles.divider, { backgroundColor: color }, animatedDividerStyle]}
    />
  );
};

const styles = StyleSheet.create({
  segmentedControlWrapper: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 20,
  },
  textWrapper: {
    flex: 1,
    elevation: 9,
    paddingHorizontal: 5,
  },
  divider: {
    width: 1,
    height: "60%",
    alignSelf: "center",
  },
});

export default memo(SegmentedControl);
