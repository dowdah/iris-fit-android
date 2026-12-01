import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  type FlatList,
  I18nManager,
  type NativeScrollEvent,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  ReduceMotion,
  scrollTo,
  type SharedValue,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { useAppReducedMotion } from '../../theme/motion';
import type { ScaleCarouselProps } from './types';

// The native snap offset is quantized to screen pixels.
const SNAP_TOLERANCE = 1;
const EXTERNAL_SCROLL_IDLE_MS = 120;

function clampPage(page: number, lastPage: number) {
  'worklet';
  return Math.max(0, Math.min(lastPage, page));
}

function getPageOffset(event: NativeScrollEvent, rtl: boolean) {
  'worklet';
  return rtl
    ? event.contentSize.width - event.layoutMeasurement.width - event.contentOffset.x
    : event.contentOffset.x;
}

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
  });

  return (
    <Animated.View
      style={[
        {
          width: cardWidth,
          marginEnd: cardGap,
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
  pageProgress,
  ref,
  onIndexChange,
  cardGap = 12,
  cardWidthRatio = 0.78,
  scaleRange = [0.92, 1, 0.92],
  rotationRange = [-2.2, 0, 2.2],
  opacityRange = [0.76, 1, 0.76],
}: ScaleCarouselProps<ItemT>) {
  const rtl = I18nManager.isRTL;
  const reducedMotion = useAppReducedMotion();
  const [containerWidth, setContainerWidth] = useState(0);
  const localProgress = useSharedValue(activeIndex);
  const scrollX = pageProgress ?? localProgress;
  const scrollVersion = useSharedValue(0);
  const dragging = useSharedValue(false);
  const momentum = useSharedValue(false);
  const externalScrollIdle = useSharedValue(0);
  const scrollRange = useSharedValue<number | null>(null);
  const targetPage = useSharedValue<number | null>(null);
  const listRef = useAnimatedRef<FlatList<ItemT>>();
  const lastReportedIndexRef = useRef(activeIndex);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const mounted = useRef(false);

  const cardWidth = containerWidth > 0 ? Math.round(containerWidth * cardWidthRatio) : 0;
  const step = cardWidth + cardGap;
  const lastPage = Math.max(0, data.length - 1);
  const horizontalInset = containerWidth > 0 ? Math.max(0, (containerWidth - cardWidth) / 2) : 0;
  // Android truncates offsets to physical pixels. Specify absolute positions to avoid drift across pages.
  const snapOffsets = useMemo(
    () => Array.from({ length: data.length }, (_, index) => index * step),
    [data.length, step],
  );
  const initialPage = useMemo(
    () => clampPage(activeIndexRef.current, lastPage),
    [lastPage, step],
  );
  const initialOffset = useMemo(() => ({ x: initialPage * step, y: 0 }), [initialPage, step]);
  const getItemLayout = useCallback(
    (_data: ArrayLike<ItemT> | null | undefined, index: number) => ({ length: step, offset: index * step, index }),
    [step],
  );

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelAnimation(externalScrollIdle);
    };
  }, [externalScrollIdle]);

  useLayoutEffect(() => {
    const index = clampPage(activeIndexRef.current, lastPage);
    scrollVersion.value += 1;
    dragging.value = false;
    momentum.value = false;
    cancelAnimation(externalScrollIdle);
    scrollRange.value = null;
    targetPage.value = null;
    scrollX.value = index;
    lastReportedIndexRef.current = index;
  }, [dragging, externalScrollIdle, lastPage, momentum, scrollRange, scrollVersion, scrollX, step, targetPage]);

  const commitIndex = useCallback(
    (index: number, version: number) => {
      if (!mounted.current || version !== scrollVersion.value || dragging.value) return;
      if (Math.abs(scrollX.value - index) * step > SNAP_TOLERANCE) return;
      if (index === lastReportedIndexRef.current) return;
      lastReportedIndexRef.current = index;
      void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
      onIndexChangeRef.current?.(index);
    },
    [dragging, scrollVersion, scrollX, step],
  );

  const scrollToPageOnUI = useCallback(
    (index: number, report: boolean) => {
      'worklet';
      if (report && targetPage.value === index && !dragging.value) return;
      cancelAnimation(externalScrollIdle);
      const version = scrollVersion.value + 1;
      scrollVersion.value = version;
      dragging.value = false;
      momentum.value = false;
      const atTarget = Math.abs(scrollX.value - index) * step <= SNAP_TOLERANCE;
      targetPage.value = atTarget ? null : index;
      const offset = index * step;
      const nativeOffset = rtl ? Math.max(0, (scrollRange.value ?? lastPage * step) - offset) : offset;
      scrollTo(listRef, nativeOffset, 0, !reducedMotion && !atTarget);
      if (atTarget && report) scheduleOnRN(commitIndex, index, version);
    },
    [commitIndex, dragging, externalScrollIdle, lastPage, listRef, momentum, reducedMotion, rtl, scrollRange, scrollVersion, scrollX, step, targetPage],
  );

  const scrollToPage = useCallback(
    (page: number, report = true) => {
      if (!listRef.current || cardWidth === 0 || !data.length || !Number.isFinite(page)) return;
      const index = clampPage(Math.round(page), lastPage);
      if (!report) lastReportedIndexRef.current = index;
      scheduleOnUI(scrollToPageOnUI, index, report);
    },
    [cardWidth, data.length, lastPage, listRef, scrollToPageOnUI],
  );

  useImperativeHandle(ref, () => ({ scrollToPage }), [scrollToPage]);

  useLayoutEffect(() => {
    if (activeIndex !== lastReportedIndexRef.current) scrollToPage(activeIndex, false);
  }, [activeIndex, scrollToPage]);

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      scrollVersion.value += 1;
      dragging.value = true;
      momentum.value = false;
      cancelAnimation(externalScrollIdle);
      targetPage.value = null;
    },
    onScroll: (event) => {
      if (cardWidth === 0) return;
      if (rtl) scrollRange.value = Math.max(0, event.contentSize.width - event.layoutMeasurement.width);
      const offset = getPageOffset(event, rtl);
      scrollX.value = clampPage(offset / step, lastPage);
      const target = targetPage.value;
      // Android's imperative scroll may not emit a momentum-end event.
      if (target !== null) {
        if (Math.abs(offset - target * step) <= SNAP_TOLERANCE) {
          targetPage.value = null;
          scheduleOnRN(commitIndex, target, scrollVersion.value);
        }
        return;
      }
      if (dragging.value || momentum.value || lastPage === 0) return;
      // TalkBack and native focus scrolling can move the list without drag or momentum events.
      const version = scrollVersion.value;
      externalScrollIdle.value = withDelay(
        EXTERNAL_SCROLL_IDLE_MS,
        withTiming(externalScrollIdle.value + 1, { duration: 0 }, (finished) => {
          if (finished && version === scrollVersion.value
            && !dragging.value && !momentum.value && targetPage.value === null) {
            scrollToPageOnUI(clampPage(Math.round(scrollX.value), lastPage), true);
          }
        }),
        ReduceMotion.Never,
      );
    },
    onEndDrag: (event) => {
      dragging.value = false;
      const offset = getPageOffset(event, rtl);
      const index = clampPage(Math.round(offset / step), lastPage);
      if (Math.abs(event.velocity?.x ?? Infinity) < 0.05
        && Math.abs(offset - index * step) <= SNAP_TOLERANCE) {
        scheduleOnRN(commitIndex, index, scrollVersion.value);
      }
    },
    onMomentumBegin: () => {
      momentum.value = true;
      cancelAnimation(externalScrollIdle);
    },
    onMomentumEnd: (event) => {
      momentum.value = false;
      if (dragging.value || targetPage.value !== null) return;
      const offset = getPageOffset(event, rtl);
      const index = clampPage(Math.round(offset / step), lastPage);
      if (Math.abs(offset - index * step) <= SNAP_TOLERANCE) {
        scheduleOnRN(commitIndex, index, scrollVersion.value);
      }
    },
  });

  const defaultKeyExtractor = (item: ItemT, index: number) =>
    keyExtractor ? keyExtractor(item, index) : `carousel-${index}`;

  return (
    <View
      style={styles.wrapper}
      onLayout={({ nativeEvent }) => {
        const nextWidth = nativeEvent.layout.width;
        if (nextWidth > 0 && nextWidth !== containerWidth) {
          setContainerWidth(nextWidth);
        }
      }}
    >
      {containerWidth > 0 && cardWidth > 0 && (
        <Animated.FlatList
          key={step}
          ref={listRef}
          data={data as ItemT[]}
          keyExtractor={defaultKeyExtractor}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToOffsets={snapOffsets}
          decelerationRate="fast"
          disableIntervalMomentum
          bounces={false}
          contentOffset={rtl ? undefined : initialOffset}
          initialScrollIndex={initialPage}
          getItemLayout={getItemLayout}
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingStart: horizontalInset,
            paddingEnd: Math.max(0, horizontalInset - cardGap),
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

export type { ScaleCarouselHandle, ScaleCarouselProps } from './types';
