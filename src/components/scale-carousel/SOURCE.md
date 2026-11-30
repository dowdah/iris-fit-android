# Reacticx Scale Carousel

Imported from [Reacticx](https://github.com/rit3zh/reacticx/tree/ca19ee82ee4ae29da5892f97452ec0b60549d65a/src/components/molecules/scale-carousel) at commit `ca19ee82ee4ae29da5892f97452ec0b60549d65a`. See the accompanying [MIT license](LICENSE).

Adapted for React Native 0.88 and Android: measures container width via `onLayout` instead of relying on `Dimensions.get("window")`, renders custom card content inside an `Animated.FlatList` with `snapToInterval` momentum snapping and compositor-only `scale` / `rotateZ` / `opacity` transforms (avoiding per-frame `BlurView` inside scrollers), syncs `activeIndex` bidirectionally with `Pagination`, and honors `useAppReducedMotion()`.
