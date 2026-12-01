import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { EyeBounds, TryOnPhoto } from '../../modules/iris-fit/src/IrisFitModule';
import { useAppReducedMotion } from '../theme/motion';
import { COLORS } from '../theme/tokens';

const RAIL_HEIGHT = 48;
const RAIL_INSET = RAIL_HEIGHT / 2;
const LABEL_SPACE = 56;
const ACCESSIBILITY_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }] as const;
const EASE_OUT = Easing.out(Easing.cubic);

type PhotoCompareProps = {
  photo: TryOnPhoto;
  crop: EyeBounds | null;
  maxHeight: number;
  split: SharedValue<number>;
  onPreviewLoad: (uri: string) => void;
};

function clampSplit(value: number) {
  'worklet';
  return Math.min(1, Math.max(0, value));
}

function labelOpacity(exposedWidth: number) {
  'worklet';
  return clampSplit((exposedWidth - LABEL_SPACE) / 12);
}

export default function PhotoCompare({ photo, crop, maxHeight, split, onPreviewLoad }: PhotoCompareProps) {
  const reducedMotion = useAppReducedMotion();
  const [availableWidth, setAvailableWidth] = useState(0);
  const [percent, setPercent] = useState(50);
  const dragging = useSharedValue(false);
  const gripScale = useSharedValue(1);
  const photoOpacity = useSharedValue(1);
  const viewport = crop ?? { left: 0, top: 0, right: photo.width, bottom: photo.height };
  const viewWidth = viewport.right - viewport.left;
  const viewHeight = viewport.bottom - viewport.top;
  const scale = Math.min(availableWidth / viewWidth, maxHeight / viewHeight);
  const width = viewWidth * scale;
  const height = viewHeight * scale;
  const railTravel = Math.max(1, availableWidth - RAIL_INSET * 2);
  const showingCrop = crop !== null;

  useEffect(() => {
    if (reducedMotion) {
      photoOpacity.value = 1;
      return;
    }
    photoOpacity.value = 0.78;
    photoOpacity.value = withTiming(1, { duration: 160, easing: EASE_OUT });
  }, [photoOpacity, reducedMotion, showingCrop]);

  function comparisonGesture(inset: number, travel: number) {
    const pan = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-10, 10])
      .onStart(({ x }) => {
        dragging.value = true;
        cancelAnimation(split);
        if (!reducedMotion) gripScale.value = withTiming(1.13, { duration: 95 });
        split.value = clampSplit((x - inset) / travel);
      })
      .onUpdate(({ x }) => {
        split.value = clampSplit((x - inset) / travel);
      })
      .onEnd(({ x, velocityX }, success) => {
        if (!success) return;
        const releasePosition = clampSplit((x - inset) / travel);
        split.value = releasePosition;
        if (reducedMotion || Math.abs(velocityX) < 420) return;
        const travelRatio = Math.min(0.1, Math.max(-0.1, velocityX * 0.022 / travel));
        split.value = withTiming(clampSplit(releasePosition + travelRatio), { duration: 150, easing: EASE_OUT });
      })
      .onFinalize(() => {
        if (!dragging.value) return;
        dragging.value = false;
        gripScale.value = reducedMotion ? 1 : withTiming(1, { duration: 140, easing: EASE_OUT });
      });
    const tap = Gesture.Tap().onEnd(({ x }, success) => {
      if (!success) return;
      cancelAnimation(split);
      split.value = clampSplit((x - inset) / travel);
    });
    return Gesture.Exclusive(pan, tap);
  }

  useAnimatedReaction(
    () => dragging.value ? null : Math.round(split.value * 100),
    (value, previous) => {
      if (value !== null && value !== previous) scheduleOnRN(setPercent, value);
    },
  );

  const imageStyle = {
    width: photo.width * scale,
    height: photo.height * scale,
    left: -viewport.left * scale,
    top: -viewport.top * scale,
  };
  const revealStyle = useAnimatedStyle(() => ({ width: width * split.value }));
  const dividerStyle = useAnimatedStyle(() => ({
    left: width * split.value - 1.5,
    opacity: split.value > 0 && split.value < 1 ? 1 : 0,
  }));
  const beforeStyle = useAnimatedStyle(() => ({ opacity: labelOpacity(width * split.value) }));
  const afterStyle = useAnimatedStyle(() => ({ opacity: labelOpacity(width * (1 - split.value)) }));
  const gripStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: railTravel * split.value }],
  }));
  const gripFeedback = useAnimatedStyle(() => ({ transform: [{ scale: gripScale.value }] }));
  const previewFeedback = useAnimatedStyle(() => ({ opacity: photoOpacity.value }));

  return (
    <View onLayout={({ nativeEvent }) => setAvailableWidth(nativeEvent.layout.width)}>
      {width > 0 && (
        <>
          <GestureDetector gesture={comparisonGesture(0, width)}>
            <Animated.View
              collapsable={false}
              testID="photo-compare"
              style={[styles.frame, { width, height }, previewFeedback]}
              importantForAccessibility="no-hide-descendants"
            >
              <Image
                source={{ uri: photo.previewUri }}
                style={[styles.image, imageStyle]}
                resizeMode="stretch"
                resizeMethod={crop ? 'scale' : undefined}
                onLoad={() => onPreviewLoad(photo.previewUri)}
              />
              <Animated.View style={[styles.reveal, { height }, revealStyle]} pointerEvents="none">
                <Image
                  source={{ uri: photo.originalUri }}
                  style={[styles.image, imageStyle]}
                  resizeMode="stretch"
                  resizeMethod={crop ? 'scale' : undefined}
                />
              </Animated.View>
              <Animated.View style={[styles.divider, dividerStyle]} pointerEvents="none">
                <View style={styles.dividerHighlight} />
              </Animated.View>
              <Animated.View style={[styles.tag, styles.before, beforeStyle]} pointerEvents="none">
                <Text maxFontSizeMultiplier={1.3} style={styles.tagText}>原图</Text>
              </Animated.View>
              <Animated.View style={[styles.tag, styles.after, afterStyle]} pointerEvents="none">
                <Text maxFontSizeMultiplier={1.3} style={styles.tagText}>试戴</Text>
              </Animated.View>
            </Animated.View>
          </GestureDetector>
          <GestureDetector gesture={comparisonGesture(RAIL_INSET, railTravel)}>
            <View
              testID="photo-compare-slider"
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel="原图与试戴对比"
              accessibilityHint="增减可调整原图所占比例"
              accessibilityValue={{ min: 0, max: 100, now: percent, text: `原图 ${percent}%，试戴 ${100 - percent}%` }}
              accessibilityActions={[...ACCESSIBILITY_ACTIONS]}
              onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName !== 'increment' && nativeEvent.actionName !== 'decrement') return;
                cancelAnimation(split);
                const step = nativeEvent.actionName === 'increment' ? 10 : -10;
                split.value = clampSplit((Math.round(split.value * 100) + step) / 100);
              }}
              style={styles.rail}
            >
              <View style={styles.railTrack} pointerEvents="none" />
              <Animated.View style={[styles.grip, gripStyle]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                <Animated.View style={[styles.gripFace, gripFeedback]}>
                  <View style={[styles.chevron, styles.chevronLeft]} />
                  <View style={[styles.chevron, styles.chevronRight]} />
                </Animated.View>
              </Animated.View>
            </View>
          </GestureDetector>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignSelf: 'center', borderRadius: 12, overflow: 'hidden', backgroundColor: COLORS.darkCardBg },
  image: { position: 'absolute', left: 0, top: 0 },
  reveal: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  divider: {
    position: 'absolute', top: 0, bottom: 0, width: 3,
    backgroundColor: COLORS.darkStageBg, alignItems: 'center',
  },
  dividerHighlight: { flex: 1, width: 1, backgroundColor: COLORS.darkTextPrimary },
  tag: { position: 'absolute', top: 9, backgroundColor: COLORS.darkStageBg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  tagText: { color: COLORS.darkTextPrimary, fontSize: 12, fontWeight: '700' },
  before: { left: 9 },
  after: { right: 9 },
  rail: { height: RAIL_HEIGHT, justifyContent: 'center' },
  railTrack: { height: 2, marginHorizontal: RAIL_INSET, borderRadius: 1, backgroundColor: '#8E7D68' },
  grip: {
    position: 'absolute', width: RAIL_HEIGHT, height: RAIL_HEIGHT,
    alignItems: 'center', justifyContent: 'center',
  },
  gripFace: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.darkAccent,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
  },
  chevron: { width: 6, height: 6, borderTopWidth: 1.5, borderRightWidth: 1.5, borderColor: COLORS.darkCtaText },
  chevronLeft: { transform: [{ rotate: '-135deg' }] },
  chevronRight: { transform: [{ rotate: '45deg' }] },
});
