# Reacticx Pressable

Imported from [Reacticx](https://github.com/rit3zh/reacticx/tree/ca19ee82ee4ae29da5892f97452ec0b60549d65a/src/components/atoms/pressable) at commit `ca19ee82ee4ae29da5892f97452ec0b60549d65a`. See the accompanying [MIT license](LICENSE).

Adapted for React Native 0.88 and Android: applies styles on a single `Animated.createAnimatedComponent(Pressable)` node instead of duplicating `style` on both outer and inner views, forwards `accessibilityState` and `hitSlop`, guards `expo-haptics` promises, and honors `PressableProvider.disableAnimations` under system reduced-motion settings.
