import type { ReactNode, Ref } from 'react';
import type { SharedValue } from 'react-native-reanimated';

export type ScaleCarouselHandle = { scrollToPage: (index: number) => void };

export interface ScaleCarouselProps<ItemT> {
  data: readonly ItemT[];
  renderItem: (info: { item: ItemT; index: number; isActive: boolean }) => ReactNode;
  keyExtractor?: (item: ItemT, index: number) => string;
  activeIndex?: number;
  pageProgress?: SharedValue<number>;
  ref?: Ref<ScaleCarouselHandle>;
  onIndexChange?: (index: number) => void;
  cardGap?: number;
  cardWidthRatio?: number;
  scaleRange?: [number, number, number];
  rotationRange?: [number, number, number];
  opacityRange?: [number, number, number];
}
