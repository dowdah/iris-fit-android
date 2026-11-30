import type { ReactNode } from 'react';

export interface ScaleCarouselProps<ItemT> {
  data: readonly ItemT[];
  renderItem: (info: { item: ItemT; index: number; isActive: boolean }) => ReactNode;
  keyExtractor?: (item: ItemT, index: number) => string;
  activeIndex?: number;
  onIndexChange?: (index: number) => void;
  cardGap?: number;
  cardWidthRatio?: number;
  scaleRange?: [number, number, number];
  rotationRange?: [number, number, number];
  opacityRange?: [number, number, number];
}
