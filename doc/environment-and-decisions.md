# 环境与技术选型

本文记录 Iris Fit Android 的技术选型、阶段 1 构建基线和 Android 真机验收步骤。

## 技术决策

| 决策 | 理由与边界 |
| --- | --- |
| React Native + Expo + TypeScript | 面向 Android 的应用界面，不把网站套入 WebView。Expo 管理构建与原生模块对接；首版不把 iOS 纳入交付。 |
| Reacticx | 按需引入触控组件并保留上游许可与来源。阶段 0 已在 Android 真机验证分段控件的点按、双向拖动和选中状态，源码与许可见[分段控件来源](../src/components/segmented-control/SOURCE.md)。 |
| Expo 本地 Kotlin 模块 | 模块源文件位于 `modules/iris-fit`，由 Expo 自动链接，负责照片解码、关键点检测、镜片合成和预览缓存。 |
| MediaPipe Face Landmarker | Android Gradle 依赖为 `com.google.mediapipe:tasks-vision:1.2.2`。使用 CPU `IMAGE` 模式，模型及镜片纹理随应用打包，试戴在手机上离线运行。 [模型来源、校验值及许可](../third-party/mediapipe-assets.md) |
| 相册与前摄 | `expo-image-picker` 使用系统选图界面，`expo-camera` 提供前摄拍照。拍照时按需申请相机权限。 |
| 拖动对比与双眼细节 | Gesture Handler 处理拖动，Reanimated 更新图层裁剪范围及分隔线位置。双眼细节使用现有检测得到的眼睑边界，在界面中对原图和试戴图应用同一裁切范围。 |
| 本地商品和购物车 | 商品目录（4 款内置款式、预设推荐、四分类）和轻量状态路由在本机运行，零新增原生依赖。购物车通过已安装的 `expo-file-system` 将状态原子写入 `Paths.document/irisfit-cart.json`（临时文件写完覆盖移动）并校验加载，无需后端、在线支付或推荐模型。 |

## 开发环境

以下为阶段 1 在 macOS 上使用的构建基线。最低安装版本为 **Android 9（API 28）**，由 `expo-build-properties` 在 Prebuild 时写入 Android 配置。真机验收在 Android 16 上进行。JavaScript 依赖的解析版本见 [package-lock.json](../package-lock.json)。

| 项目 | 阶段 1 构建或验收版本 |
| --- | --- |
| Node.js / npm | `24.19.0` / `11.17.0` |
| Expo / Expo Dev Client | SDK 58（`expo@58.1.0`）/ `58.0.22` |
| React Native / React / TypeScript | `0.88.1` / `19.3.0` / `6.0.3` |
| Expo 选图 / 相机 | `expo-image-picker@58.0.10` / `expo-camera@58.0.14` |
| Android Studio / JDK | `2026.2` / Homebrew OpenJDK `17.0.21.0.3` |
| Gradle Wrapper / Kotlin Gradle 插件 | `9.4.1` / `2.2.10` |
| Android SDK | 编译 API 37（`android-37.0`），目标 API 36，最低 API 28 |
| Build Tools / Platform-Tools（ADB） | `37.0.0` / `36.0.0` |
| NDK / CMake | `27.1.12297006` / `3.22.1` |
| 真机 | `NE2210`，Android 16（API 36），`arm64-v8a` |

在 Android Studio 的 SDK Manager 中检查 SDK 平台、Build Tools、Platform-Tools、NDK 和 CMake。在构建终端导出 `ANDROID_HOME` 和 `JAVA_HOME`，分别指向本机 Android SDK 和 JDK 17。如果在 Android Studio 中运行 Gradle，也将项目的 Gradle JDK 选为 JDK 17。

安装新原生依赖时用 `npx expo install` 选择与当前 Expo SDK 匹配的版本。提交依赖清单、锁文件和第三方许可，本机 SDK 路径、密钥和测试样张留在本机。

## 真机构建和验证

1. 在仓库根目录执行以下命令。使用 nvm 时，可先执行 `nvm use` 加载 [.nvmrc](../.nvmrc) 中的 Node.js 版本。

   ```sh
   export PATH="$JAVA_HOME/bin:$PATH"
   java -version
   npm ci
   npx expo prebuild --clean --platform android
   ```

   Prebuild 会重新生成根目录的 `android/`。原生模块源码保存在 `modules/`。如需用 Android Studio 调试原生代码，可打开生成的 `android/` 工程。

2. 在真机打开 USB 调试，通过 USB 连接开发机并在手机上接受授权。将下面的序列号替换为自己的测试机序列号。`get-state` 返回 `device` 后，将真机的 8081 端口转发到本机 Metro。

   ```sh
   DEVICE_SERIAL='你的测试机序列号'
   "$ANDROID_HOME/platform-tools/adb" -s "$DEVICE_SERIAL" get-state
   "$ANDROID_HOME/platform-tools/adb" -s "$DEVICE_SERIAL" reverse tcp:8081 tcp:8081
   REACT_NATIVE_PACKAGER_HOSTNAME=127.0.0.1 npx expo run:android --device "$DEVICE_SERIAL"
   ```

   命令会构建和安装应用，并启动 Metro。手机出现系统安装确认时，核对包名 `io.github.dowdah.irisfit` 后确认。自定义 Kotlin 模块通过项目的 Expo Dev Client 开发版加载，运行时保持 Metro 在线。修改 Kotlin 代码或原生依赖后，重新执行构建和安装。

3. 打开应用进入「Iris Fit 美瞳馆」首页，检查精选推荐和四分类筛选，进入商品详情页可点击「加入购物车」或通过「照片试戴」传入对应 `lensId` 进入试戴页。在试戴页选择「从相册选图」或「前摄拍照」，切换灰、棕镜片并左右拖动分隔线查看效果；切款会同步切换底部关联商品，点击「结束试戴」清理本次试戴缓存，在「购物车」页可调整数量、清空并重启验证持久化。
4. 成功出图后，点右上角「双眼细节」放大，把分隔线拖到一侧，再切换镜片；确认两个图层仍对齐，分隔线保留切换前的位置。点「返回全图」确认回到完整照片。旧调试 APK 如果没有返回双眼坐标，仍可全图对比；验证双眼细节需要重新构建并安装新版调试 APK，仅刷新 Metro 不会更新 Kotlin 模块。
5. 试戴页在开发版提供「试戴样张」和「无脸对照」。验证端侧离线处理时，在手机上关闭 Wi‑Fi 和移动数据，保留 USB 转发与本机 Metro，再打开应用并点击「试戴样张」。正常样张应出图，无脸样张应提示换图并清除先前的预览，此时不显示双眼细节入口。

调试 APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

## 阶段 1 实测结果

- Android 16 真机通过相册、前摄实拍、拖动对比、切款及异常流程验收。一次相册导入后切换两次镜片，日志共记录一次推理。选图时开启「不保留活动」，Activity 重建后也能恢复照片并出图。
- 首轮固定样张离线冷启动测试中，模型初始化约 150 毫秒，检测约 58 毫秒，首张试戴图约 1.12 秒显示。
- 阶段 1 通过干净 Prebuild、APK 随包模型校验、TypeScript 和 Expo Doctor 20/20 检查。 [阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3)

## 阶段 2 实测结果

- 阶段 2 零新增原生依赖与 Kotlin 改动，通过 `npx tsc --noEmit`、4 组临时隔离纯逻辑单测（目录筛选/`lensId` 切换与购物车逻辑/持久化校验）、`npx expo install --check`、Expo Doctor `20/20` 及 Android 离线 JS bundle + 纹理资产导出校验。
- 在同一台 Android 16 真机（`NE2210`）通过 Metro 实测验证商城首页推荐与分类过滤、商品详情携 `lensId='brown'` 进入试戴首图渲染（`detectMs=87`、`firstImageMs=1255`）、切款灰色并拖动对比（`composeMs=505` 无二次检测）、无脸对照、结束试戴，以及购物车增减/移除/清空与 `am force-stop` 强杀冷启动后的数据保留。

## 阶段 2.1 实测结果

- Android 16 真机通过 Metro 验证了首页轮播和分类切换、详情页加购反馈、购物车金额与数量更新及重启后的持久化。
- 双眼细节使用内置样张验证：默认显示全图、可放大双眼并返回全图、拖动或切换镜片时两层保持对齐、切换查看范围时保留分隔线位置。换成无脸样张或结束试戴后，不再显示双眼细节入口。该功能已通过 TypeScript 检查、Android JS bundle 导出以及包含新原生接口的调试 APK 验证，未新增依赖。

阶段 3 将使用内置 JavaScript bundle 的交付 APK 验证离线启动和首版流程。

参考：[Expo 本地 Android 构建](https://docs.expo.dev/guides/local-app-development/) · [自定义原生代码](https://docs.expo.dev/workflow/customizing/) · [MediaPipe Android 示例](https://github.com/google-ai-edge/mediapipe-samples/tree/main/examples/face_landmarker/android)
