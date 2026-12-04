# Iris Fit Android

Android 美瞳商城，支持照片试戴、前摄实时预览和同图多款对比。试戴用于预览镜片外观。照片与相机画面在设备上处理，商品目录与镜片纹理由云端提供。收藏、购物车和模拟订单保存在设备上。

## 开发与检查

使用 [.nvmrc](.nvmrc) 指定的 Node.js 版本。Android 构建需要 JDK 17、Android SDK，以及正确设置的 `JAVA_HOME` 和 `ANDROID_HOME`。

```sh
npm ci
npm run check
npm run prebuild:android
npm run test:android
npm run build:android:arm64
npm run check:android:release
```

生成的 Android Studio 工程位于 `android/`。独立 Release 产物为 `android/app/build/outputs/apk/release/app-release.apk`。专用机连接并开启 USB 调试后，可用 `npm run android` 安装和启动开发版。

账号联调使用 `npm run account:server`。在 Expo 生成工程、构建和启动前设置 `EXPO_PUBLIC_IRIS_FIT_ACCOUNT_URL=http://127.0.0.1:8787`，并运行 `sh scripts/device-adb.sh reverse tcp:8787 tcp:8787`。联调结束后移除该转发。

[历史真机验收及工具链记录](https://github.com/dowdah/iris-fit-android/blob/e2143e8288bad09415ad4a02c43130350f149b06/doc/environment-and-decisions.md)

[历史架构记录](https://github.com/dowdah/iris-fit-android/blob/e2143e8288bad09415ad4a02c43130350f149b06/doc/architecture.md)
