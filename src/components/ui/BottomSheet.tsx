import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable as RNPressable, StyleSheet, Text, View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppLineIcon from '../AppLineIcon';
import { useAppReducedMotion } from '../../theme/motion';
import { COLORS, MOTION, RADIUS, SPACE, SPRINGS, TYPE } from '../../theme/tokens';

type BottomSheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxHeight?: `${number}%` | number;
  dismissible?: boolean;
};

export default function BottomSheet({
  visible, onClose, title, children, footer, maxHeight = '82%', dismissible = true,
}: BottomSheetProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useAppReducedMotion();
  const [rendered, setRendered] = useState(visible);
  const [panelHeight, setPanelHeight] = useState(0);
  const progress = useSharedValue(0);
  const dragY = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (visible) {
      if (timer.current) clearTimeout(timer.current);
      setRendered(true);
      dragY.value = 0;
      progress.value = reducedMotion ? 1 : withSpring(1, SPRINGS.sheet);
      return;
    }
    if (!rendered) return;
    progress.value = reducedMotion
      ? 0
      : withTiming(0, { duration: MOTION.fast, easing: Easing.out(Easing.cubic) });
    timer.current = setTimeout(() => {
      timer.current = null;
      setRendered(false);
    }, reducedMotion ? 0 : MOTION.fast);
  }, [dragY, progress, reducedMotion, rendered, visible]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * Math.max(panelHeight, 360) + dragY.value }],
  }));
  const handleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + Math.min(0.04, dragY.value / 900) }],
  }));

  const pan = Gesture.Pan()
    .enabled(dismissible)
    .activeOffsetY([-8, 8])
    .onUpdate((event) => {
      dragY.value = Math.max(0, event.translationY);
    })
    .onEnd((event) => {
      const threshold = Math.min(120, Math.max(56, panelHeight * 0.24));
      if (event.translationY > threshold || event.velocityY > 800) {
        dragY.value = withTiming(Math.max(panelHeight, 360), { duration: MOTION.fast });
        scheduleOnRN(onClose);
      } else {
        dragY.value = withSpring(0, SPRINGS.snappy);
      }
    });

  if (!rendered) return null;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.gestureRoot}>
        <KeyboardAvoidingView
          style={styles.root}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Animated.View style={[styles.backdrop, backdropStyle]}>
            <RNPressable
              accessibilityRole={dismissible ? 'button' : undefined}
              accessibilityLabel={dismissible ? '关闭弹层' : undefined}
              disabled={!dismissible}
              onPress={onClose}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <Animated.View
            accessibilityViewIsModal
            onLayout={({ nativeEvent }) => setPanelHeight(nativeEvent.layout.height)}
            style={[
              styles.panel,
              { maxHeight, paddingBottom: Math.max(SPACE.lg, insets.bottom + SPACE.sm) },
              panelStyle,
            ]}
          >
            <GestureDetector gesture={pan}>
              <View collapsable={false} style={styles.handleArea}>
                <Animated.View style={[styles.handle, handleStyle]} />
              </View>
            </GestureDetector>
            {title && (
              <View style={styles.header}>
                <Text accessibilityRole="header" style={styles.title}>{title}</Text>
                <RNPressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭"
                  onPress={onClose}
                  style={styles.close}
                >
                  <AppLineIcon name="close" color={COLORS.inkMuted} size={20} />
                </RNPressable>
              </View>
            )}
            <View style={styles.content}>{children}</View>
            {footer && <View style={styles.footer}>{footer}</View>}
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  gestureRoot: { flex: 1 },
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.scrim,
  },
  panel: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.xs,
  },
  handleArea: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 28,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.lineStrong,
  },
  header: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
    paddingBottom: SPACE.sm,
  },
  title: { ...TYPE.title, color: COLORS.ink, flexShrink: 1 },
  close: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.control,
  },
  content: { flexShrink: 1 },
  footer: { paddingTop: SPACE.md },
});
