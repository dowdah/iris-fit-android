import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, useAnimatedStyle, useSharedValue, withDecay,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { EyeBounds, TryOnPhoto } from '../../modules/iris-fit/src/IrisFitModule';

type PhotoCompareProps = {
  photo: TryOnPhoto;
  crop: EyeBounds | null;
  onPreviewLoad: (uri: string) => void;
};

export default function PhotoCompare({ photo, crop, onPreviewLoad }: PhotoCompareProps) {
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const [percent, setPercent] = useState(50);
  const split = useSharedValue(0.5);
  const viewport = crop ?? { left: 0, top: 0, right: photo.width, bottom: photo.height };
  const viewWidth = viewport.right - viewport.left;
  const viewHeight = viewport.bottom - viewport.top;
  const scale = Math.min(layout.width / viewWidth, layout.height / viewHeight);
  const width = viewWidth * scale;
  const height = viewHeight * scale;
  // Both image layers use the same viewport; the existing divider only clips the original layer.
  const imageStyle = {
    width: photo.width * scale,
    height: photo.height * scale,
    left: -viewport.left * scale,
    top: -viewport.top * scale,
  };

  const drag = Gesture.Pan()
    .minDistance(0)
    .onStart((event) => {
      cancelAnimation(split);
      split.value = Math.max(0, Math.min(1, event.x / width));
    })
    .onUpdate((event) => {
      split.value = Math.max(0, Math.min(1, event.x / width));
    })
    .onEnd((event) => {
      scheduleOnRN(setPercent, Math.round(split.value * 100));
      split.value = withDecay({ velocity: event.velocityX, velocityFactor: 1 / width, clamp: [0, 1] }, (finished) => {
        if (finished) scheduleOnRN(setPercent, Math.round(split.value * 100));
      });
    });

  const revealStyle = useAnimatedStyle(() => ({ width: width * split.value }));
  const dividerStyle = useAnimatedStyle(() => ({ left: width * split.value }));

  return (
    <View
      style={styles.container}
      onLayout={({ nativeEvent }) => {
        const { width: layoutWidth, height: layoutHeight } = nativeEvent.layout;
        setLayout({ width: layoutWidth, height: layoutHeight });
      }}
    >
      {width > 0 && (
        <GestureDetector gesture={drag}>
          <View style={[styles.frame, { width, height }]} collapsable={false} testID="photo-compare">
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
            <Text style={[styles.tag, styles.before]} pointerEvents="none">原图</Text>
            <Text style={[styles.tag, styles.after]} pointerEvents="none">试戴</Text>
            <Animated.View style={[styles.divider, dividerStyle]} pointerEvents="box-none">
              <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel="原图和试戴效果对比"
                accessibilityHint="左右拖动分隔线查看效果"
                accessibilityValue={{ min: 0, max: 100, now: percent }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={({ nativeEvent }) => {
                  cancelAnimation(split);
                  const change = nativeEvent.actionName === 'increment' ? 0.1 : -0.1;
                  const value = Math.max(0, Math.min(1, split.value + change));
                  split.value = value;
                  setPercent(Math.round(value * 100));
                }}
                style={[styles.handle, crop && styles.detailHandle]}
              >
                <Text style={styles.chevrons}>‹ ›</Text>
              </View>
            </Animated.View>
          </View>
        </GestureDetector>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  frame: { borderRadius: 12, overflow: 'hidden' },
  image: { position: 'absolute', left: 0, top: 0 },
  reveal: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  divider: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: '#fff', justifyContent: 'center' },
  handle: {
    position: 'absolute', left: -21, width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', elevation: 4,
  },
  // Keep the grip clear of the irises when the image is magnified.
  detailHandle: { bottom: 8 },
  chevrons: { color: '#17272a', fontSize: 23, fontWeight: '600', marginTop: -2 },
  tag: {
    position: 'absolute', top: 10, backgroundColor: '#142226bf', color: '#fff',
    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '600',
  },
  before: { left: 10 },
  after: { right: 10 },
});
