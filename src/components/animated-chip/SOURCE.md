# Reacticx Animated Chip

Imported from [Reacticx](https://github.com/rit3zh/reacticx/tree/ca19ee82ee4ae29da5892f97452ec0b60549d65a/src/components/molecules/animated-chip) at commit `ca19ee82ee4ae29da5892f97452ec0b60549d65a`. See the accompanying [MIT license](LICENSE).

Adapted for Iris Fit Android's dynamic cloud category bar: replaces the `@/` compound-component helper with `Object.assign`, enforces a `44dp` minimum touch height (`LAYOUT.minTouchTarget`), honors `useAppReducedMotion()`, keeps every category label visible inside horizontal scroll bars while animating `progress`-driven color/border/scale springs and optional count badges, and wraps `expo-haptics` calls safely.
