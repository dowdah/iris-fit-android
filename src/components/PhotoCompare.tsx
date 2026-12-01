import { useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Image, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { EyeBounds, TryOnPhoto } from '../../modules/iris-fit/src/IrisFitModule';
import { useAppReducedMotion } from '../theme/motion';
import { COLORS } from '../theme/tokens';

const RAIL_HEIGHT = 48;
const FRAME_GUTTER = 20;
const DIVIDER_WIDTH = 3;
const REVEAL_DURATION = 200;
const LABEL_SPACE = 56;
const LABEL_FADE_WIDTH = 12;
const TAG_INSET = 9;
const ACCESSIBILITY_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }] as const;
const EASE_OUT = Easing.out(Easing.cubic);

type PhotoCompareProps = {
  photo: TryOnPhoto;
  crop: EyeBounds | null;
  maxHeight: number;
  split: SharedValue<number>;
  animateReveal: boolean;
  active: boolean;
  onImagesSettled: (resultId: string, loaded: boolean) => void;
};

function clampSplit(value: number) {
  'worklet';
  return Math.min(1, Math.max(0, value));
}

function labelOpacity(exposedWidth: number) {
  'worklet';
  return clampSplit((exposedWidth - LABEL_SPACE) / LABEL_FADE_WIDTH);
}

export default function PhotoCompare({
  photo, crop, maxHeight, split, animateReveal, active, onImagesSettled,
}: PhotoCompareProps) {
  const reducedMotion = useAppReducedMotion();
  const [availableWidth, setAvailableWidth] = useState(0);
  const [percent, setPercent] = useState(50);
  const dragging = useSharedValue(false);
  const gripScale = useSharedValue(1);
  const revealOnMount = useRef(animateReveal && !reducedMotion).current;
  const reveal = useSharedValue(revealOnMount ? 0 : 1);
  const decoded = useRef<{ original: boolean | null; preview: boolean | null }>({
    original: null,
    preview: null,
  });
  const reported = useRef(false);
  const viewport = crop ?? { left: 0, top: 0, right: photo.width, bottom: photo.height };
  const viewWidth = viewport.right - viewport.left;
  const viewHeight = viewport.bottom - viewport.top;
  const frameLimit = Math.max(0, availableWidth - FRAME_GUTTER * 2);
  const scale = Math.min(frameLimit / viewWidth, maxHeight / viewHeight);
  const width = viewWidth * scale;
  const height = viewHeight * scale;
  const frameLeft = (availableWidth - width) / 2;
  const labelsBesideFrame = width < LABEL_SPACE + LABEL_FADE_WIDTH;
  const labelInset = labelsBesideFrame ? TAG_INSET : frameLeft + TAG_INSET;
  const labelWidth = labelsBesideFrame ? availableWidth : width;
  const visibleSplit = useDerivedValue(() => 1 - (1 - split.value) * reveal.value);

  useLayoutEffect(() => {
    if (!active) return;
    reveal.value = revealOnMount
      ? withTiming(1, { duration: REVEAL_DURATION, easing: EASE_OUT })
      : 1;
  }, [active, reveal, revealOnMount]);

  function finishImage(layer: 'original' | 'preview', success: boolean) {
    const images = decoded.current;
    if (reported.current || images[layer] !== null) return;
    images[layer] = success;
    if (success && (images.original === null || images.preview === null)) return;
    reported.current = true;
    onImagesSettled(photo.resultId, success);
  }

  function comparisonGesture(inset: number, isRail: boolean) {
    const pan = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-10, 10])
      .onBegin(() => {
        if (isRail && !reducedMotion) gripScale.value = withTiming(0.94, { duration: 85 });
      })
      .onStart(({ x }) => {
        dragging.value = true;
        reveal.value = 1;
        if (!reducedMotion) gripScale.value = withTiming(1.08, { duration: 95 });
        split.value = clampSplit((x - inset) / width);
      })
      .onUpdate(({ x }) => {
        split.value = clampSplit((x - inset) / width);
      })
      .onEnd(({ x }, success) => {
        if (success) split.value = clampSplit((x - inset) / width);
      })
      .onFinalize(() => {
        if (!dragging.value && !isRail) return;
        dragging.value = false;
        gripScale.value = reducedMotion ? 1 : withTiming(1, { duration: 140, easing: EASE_OUT });
      });
    const tap = Gesture.Tap().onEnd(({ x }, success) => {
      if (!success) return;
      reveal.value = 1;
      split.value = clampSplit((x - inset) / width);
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
    start: -viewport.left * scale,
    top: -viewport.top * scale,
  };
  // Move a fixed-size clip and counter-translate its image to keep both photos registered.
  const revealStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: width * (visibleSplit.value - 1) }],
  }));
  const originalStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: width * (1 - visibleSplit.value) }],
  }));
  const dividerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: width * visibleSplit.value }],
    opacity: visibleSplit.value > 0 && visibleSplit.value < 1 ? 1 : 0,
  }));
  const beforeStyle = useAnimatedStyle(() => ({ opacity: labelOpacity(labelWidth * visibleSplit.value) }));
  const afterStyle = useAnimatedStyle(() => ({ opacity: labelOpacity(labelWidth * (1 - visibleSplit.value)) }));
  const trialTrackStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: 1 - visibleSplit.value }],
  }));
  const gripStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: width * visibleSplit.value }],
  }));
  const gripFeedback = useAnimatedStyle(() => ({ transform: [{ scale: gripScale.value }] }));

  return (
    <View style={styles.comparison} onLayout={({ nativeEvent }) => setAvailableWidth(nativeEvent.layout.width)}>
      {width > 0 && (
        <>
          <GestureDetector gesture={comparisonGesture(0, false)}>
            <View
              collapsable={false}
              testID="photo-compare"
              style={[styles.frame, { marginStart: frameLeft, width, height }]}
              importantForAccessibility="no-hide-descendants"
            >
              <Image
                source={{ uri: photo.previewUri }}
                style={[styles.image, imageStyle]}
                resizeMode="stretch"
                resizeMethod={crop ? 'scale' : undefined}
                fadeDuration={0}
                onLoad={() => finishImage('preview', true)}
                onError={() => finishImage('preview', false)}
              />
              <Animated.View style={[styles.reveal, revealStyle]} pointerEvents="none">
                <Animated.View style={[StyleSheet.absoluteFill, originalStyle]}>
                  <Image
                    source={{ uri: photo.originalUri }}
                    style={[styles.image, imageStyle]}
                    resizeMode="stretch"
                    resizeMethod={crop ? 'scale' : undefined}
                    fadeDuration={0}
                    onLoad={() => finishImage('original', true)}
                    onError={() => finishImage('original', false)}
                  />
                </Animated.View>
              </Animated.View>
              <Animated.View style={[styles.divider, dividerStyle]} pointerEvents="none">
                <View style={styles.dividerHighlight} />
              </Animated.View>
            </View>
          </GestureDetector>
          <Animated.View
            style={[styles.tag, { start: labelInset }, beforeStyle]}
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
          >
            <Text maxFontSizeMultiplier={1.3} style={styles.tagText}>原图</Text>
          </Animated.View>
          <Animated.View
            style={[styles.tag, { end: labelInset }, afterStyle]}
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
          >
            <Text maxFontSizeMultiplier={1.3} style={styles.tagText}>试戴</Text>
          </Animated.View>
          <GestureDetector gesture={comparisonGesture(frameLeft, true)}>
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
                reveal.value = 1;
                const step = nativeEvent.actionName === 'increment' ? 10 : -10;
                const next = Math.min(100, Math.max(0, Math.round(split.value * 100) + step));
                split.value = next / 100;
                AccessibilityInfo.announceForAccessibility(`原图 ${next}%，试戴 ${100 - next}%`);
              }}
              style={styles.rail}
            >
              <View style={[styles.railTrack, { marginStart: frameLeft, width }]} pointerEvents="none">
                <Animated.View style={[styles.trialTrack, trialTrackStyle]} />
              </View>
              <Animated.View
                style={[styles.grip, { start: frameLeft - RAIL_HEIGHT / 2 }, gripStyle]}
                pointerEvents="none"
                importantForAccessibility="no-hide-descendants"
              >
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
  // Image crops and touch/transforms all use the same left-origin coordinate system.
  comparison: { direction: 'ltr' },
  frame: { borderRadius: 12, overflow: 'hidden', backgroundColor: COLORS.darkCardBg },
  image: { position: 'absolute', top: 0 },
  reveal: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  divider: {
    position: 'absolute', top: 0, bottom: 0, start: -DIVIDER_WIDTH / 2, width: DIVIDER_WIDTH,
    backgroundColor: COLORS.darkStageBg, alignItems: 'center',
  },
  dividerHighlight: { flex: 1, width: 1, backgroundColor: COLORS.darkAccent },
  tag: { position: 'absolute', top: TAG_INSET, backgroundColor: COLORS.darkStageBg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  tagText: { color: COLORS.darkTextPrimary, fontSize: 12, fontWeight: '700' },
  rail: { height: RAIL_HEIGHT, justifyContent: 'center' },
  railTrack: { height: 2, borderRadius: 1, overflow: 'hidden', backgroundColor: '#8E7D68' },
  trialTrack: {
    ...StyleSheet.absoluteFill, backgroundColor: COLORS.darkAccent, transformOrigin: 'right center',
  },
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
