import { useEffect } from 'react';
import { Pressable as RNPressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useAppReducedMotion } from '../theme/motion';
import { COLORS, LAYOUT, SPRINGS } from '../theme/tokens';

type MorphToastProps = {
  visible: boolean;
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
  suppressed?: boolean;
  announceMessage?: boolean;
};

export default function MorphToast({
  visible,
  message,
  actionLabel,
  onAction,
  onDismiss,
  suppressed = false,
  announceMessage = true,
}: MorphToastProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useAppReducedMotion();
  const shown = visible && !suppressed && Boolean(message);

  const progress = useSharedValue(0);
  const dragY = useSharedValue(0);

  useEffect(() => {
    dragY.value = 0;
    if (!shown) {
      progress.value = 0;
      return;
    }
    if (reducedMotion) {
      progress.value = withTiming(1, { duration: 120 });
    } else {
      progress.value = withSpring(1, SPRINGS.bouncy);
    }
  }, [shown, reducedMotion, progress, dragY]);

  const swipeDismiss = Gesture.Pan()
    .activeOffsetY([-10, 10])
    .onUpdate((event) => {
      dragY.value = Math.min(0, event.translationY);
    })
    .onEnd((event) => {
      if (event.translationY < -18 || event.velocityY < -350) {
        scheduleOnRN(onDismiss);
      }
    })
    .onFinalize(() => {
      dragY.value = reducedMotion ? 0 : withSpring(0, SPRINGS.snappy);
    });

  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.value;
    if (reducedMotion) {
      return {
        opacity: p,
        transform: [{ translateY: 0 }, { scale: 1 }],
      };
    }
    return {
      opacity: p,
      transform: [
        { translateY: (1 - p) * -28 + dragY.value },
        { scale: 0.94 + p * 0.06 },
      ],
    };
  });

  if (!shown) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { top: insets.top + 8 }]}
    >
      <GestureDetector gesture={swipeDismiss}>
        <Animated.View style={[styles.pill, animatedStyle]}>
          <View style={styles.dot} />
          <Text accessibilityLiveRegion={announceMessage ? 'polite' : 'none'} style={styles.message}>
            {message}
          </Text>
          {actionLabel && onAction && (
            <RNPressable
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              onPress={onAction}
              style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
            >
              <Text style={styles.actionText}>{actionLabel}</Text>
            </RNPressable>
          )}
          <RNPressable
            accessibilityRole="button"
            accessibilityLabel="关闭提示"
            onPress={onDismiss}
            style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
          >
            <Text style={styles.closeText}>✕</Text>
          </RNPressable>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 40,
    alignItems: 'center',
  },
  pill: {
    width: '100%',
    maxWidth: 480,
    minHeight: 50,
    borderRadius: 22,
    backgroundColor: COLORS.toastBg,
    borderWidth: 1,
    borderColor: COLORS.toastBorder,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    elevation: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.darkAccent,
  },
  message: {
    flex: 1,
    color: COLORS.darkTextPrimary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  actionButton: {
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: COLORS.darkCtaBg,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  actionText: {
    color: COLORS.darkCtaText,
    fontSize: 12,
    fontWeight: '800',
  },
  closeButton: {
    minWidth: LAYOUT.minTouchTarget,
    minHeight: LAYOUT.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
  },
  closeText: {
    color: COLORS.darkTextSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
