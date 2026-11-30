import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  type FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics';
import { scheduleOnRN } from 'react-native-worklets';

import { useAppReducedMotion } from '../../theme/motion';
import type { ScaleCarouselProps } from './types';

function ScaleCarouselCard<ItemT>({
  item,
  index,
  isActive,
  scrollX,
  cardWidth,
  cardGap,
  scaleRange,
  rotationRange,
  opacityRange,
  reducedMotion,
  renderItem,
}: {
  item: ItemT;
  index: number;
  isActive: boolean;
  scrollX: SharedValue<number>;
  cardWidth: number;
  cardGap: number;
  scaleRange: [number, number, number];
  rotationRange: [number, number, number];
  opacityRange: [number, number, number];
  reducedMotion: boolean;
  renderItem: ScaleCarouselProps<ItemT>['renderItem'];
}) {
  const animatedStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return {
        transform: [{ scale: 1 }, { rotateZ: '0deg' }],
        opacity: 1,
      };
    }

    const input = [index - 1, index, index + 1];
    const scale = interpolate(scrollX.value, input, scaleRange, Extrapolation.CLAMP);
    const rotate = interpolate(scrollX.value, input, rotationRange, Extrapolation.CLAMP);
    const opacity = interpolate(scrollX.value, input, opacityRange, Extrapolation.CLAMP);

    return {
      transform: [{ scale }, { rotateZ: `${rotate}deg` }],
      opacity,
    };
  }, [index, scaleRange, rotationRange, opacityRange, reducedMotion]);

  return (
    <Animated.View
      style={[
        {
          width: cardWidth,
          marginRight: cardGap,
        },
        animatedStyle,
      ]}
    >
      {renderItem({ item, index, isActive })}
    </Animated.View>
  );
}

export function ScaleCarousel<ItemT>({
  data,
  renderItem,
  keyExtractor,
  activeIndex = 0,
  onIndexChange,
  cardGap = 12,
  cardWidthRatio = 0.78,
  scaleRange = [0.92, 1, 0.92],
  rotationRange = [-2.2, 0, 2.2],
  opacityRange = [0.76, 1, 0.76],
}: ScaleCarouselProps<ItemT>) {
  const reducedMotion = useAppReducedMotion();
  const [containerWidth, setContainerWidth] = useState(0);
  const scrollX = useSharedValue(activeIndex);
  const listRef = useRef<FlatList<ItemT>>(null);
  const lastReportedIndexRef = useRef(activeIndex);

  const cardWidth = containerWidth > 0 ? Math.round(containerWidth * cardWidthRatio) : 0;
  const step = cardWidth + cardGap;
  const horizontalInset = containerWidth > 0 ? Math.max(0, (containerWidth - cardWidth) / 2) : 0;

  const commitIndex = useCallback(
    (nextIndex: number) => {
      if (data.length === 0) return;
      const clamped = Math.max(0, Math.min(data.length - 1, nextIndex));
      if (clamped !== lastReportedIndexRef.current) {
        lastReportedIndexRef.current = clamped;
        void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
        onIndexChange?.(clamped);
      }
    },
    [data.length, onIndexChange],
  );

  useEffect(() => {
    if (containerWidth <= 0 || step <= 0 || data.length === 0) return;
    const clamped = Math.max(0, Math.min(data.length - 1, activeIndex));
    if (clamped !== lastReportedIndexRef.current) {
      lastReportedIndexRef.current = clamped;
      listRef.current?.scrollToOffset({
        offset: clamped * step,
        animated: !reducedMotion,
      });
      if (reducedMotion) {
        scrollX.value = clamped;
      }
    }
  }, [activeIndex, containerWidth, step, data.length, reducedMotion, scrollX]);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (step <= 0) return;
      scrollX.value = event.contentOffset.x / step;
    },
    onMomentumEnd: (event) => {
      if (step <= 0) return;
      const next = Math.round(event.contentOffset.x / step);
      scheduleOnRN(commitIndex, next);
    },
  });

  const handleScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (step <= 0) return;
      const velocityX = event.nativeEvent.velocity?.x ?? 0;
      if (Math.abs(velocityX) < 0.05) {
        commitIndex(Math.round(event.nativeEvent.contentOffset.x / step));
      }
    },
    [step, commitIndex],
  );

  const defaultKeyExtractor = (item: ItemT, index: number) =>
    keyExtractor ? keyExtractor(item, index) : `carousel-${index}`;

  return (
    <View
      style={styles.wrapper}
      onLayout={({ nativeEvent }) => {
        const nextWidth = Math.floor(nativeEvent.layout.width);
        if (nextWidth > 0 && nextWidth !== containerWidth) {
          setContainerWidth(nextWidth);
        }
      }}
    >
      {containerWidth > 0 && cardWidth > 0 && (
        <Animated.FlatList
          ref={listRef as React.RefObject<Animated.FlatList<ItemT>>}
          data={data as ItemT[]}
          keyExtractor={defaultKeyExtractor}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          decelerationRate="fast"
          disableIntervalMomentum
          bounces={false}
          onScroll={onScroll}
          onScrollEndDrag={handleScrollEndDrag}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingLeft: horizontalInset,
            paddingRight: Math.max(0, horizontalInset - cardGap),
            alignItems: 'center',
          }}
          style={styles.list}
          renderItem={({ item, index }) => (
            <ScaleCarouselCard
              item={item}
              index={index}
              isActive={index === activeIndex}
              scrollX={scrollX}
              cardWidth={cardWidth}
              cardGap={cardGap}
              scaleRange={scaleRange}
              rotationRange={rotationRange}
              opacityRange={opacityRange}
              reducedMotion={reducedMotion}
              renderItem={renderItem}
            />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignSelf: 'stretch',
  },
  list: {
    flexGrow: 0,
  },
});

export type { ScaleCarouselProps } from './types';
