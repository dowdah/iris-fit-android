# Reacticx Segmented Control

Imported from [Reacticx](https://github.com/rit3zh/reacticx/tree/ca19ee82ee4ae29da5892f97452ec0b60549d65a/src/components/organisms/segmented-control) at commit `ca19ee82ee4ae29da5892f97452ec0b60549d65a`. See the accompanying [MIT license](LICENSE).

The Android integration keeps drag indices in Reanimated shared values so a gesture can cross segments and reverse before React renders. It uses React Native 0.88's absolute-fill style and lets Reanimated infer the blur component's props. It also exposes the selected state to Android accessibility services, tunes tap/drag scale springs (`1.05` / `1.04`) to fit narrow mobile containers, and honors system reduced-motion settings.
