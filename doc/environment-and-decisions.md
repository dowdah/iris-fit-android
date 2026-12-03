# 环境与技术选型

本文记录 Iris Fit Android 的技术选型、阶段 1 构建基线、各阶段的 Android 真机验收，以及 PR #11 的界面与交易验收。

## 技术决策

| 决策 | 理由与边界 |
| --- | --- |
| React Native + Expo + TypeScript | 面向 Android 的应用界面，不把网站套入 WebView。Expo 管理构建与原生模块对接；首版不把 iOS 纳入交付。 |
| Reacticx | 按需引入触控与动效组件并保留上游许可与来源。阶段 2.1 引入按压反馈、滚动数字、缩放轮播与分页指示器。阶段 2.2b 使用可横向滚动的 Animated Chip 展示动态分类。阶段 2.3 复用 Pressable，为选图、前摄、查看模式切换和换照片等操作提供按压反馈。PR #11 在 `src/components/ui/` 增加共用按钮、卡片、页头、空态、分段控件、可折叠容器和可拖拽底部弹层。[Animated Chip](../src/components/animated-chip/SOURCE.md) · [Pressable](../src/components/pressable/SOURCE.md) · [Number Flow](../src/components/number-flow/SOURCE.md) · [Scale Carousel](../src/components/scale-carousel/SOURCE.md) · [Pagination](../src/components/pagination/SOURCE.md) |
| 设计 token 与字体 | `src/theme/tokens.ts` 统一语义颜色、字阶、间距、圆角、控件和动效。Archivo（SIL OFL 1.1）只子集化品牌名、价格和数字所需字形，两个静态 TTF 合计约 32KB，运行时经 `useFonts` 加载并由 SplashScreen 门控；中文继续使用系统字体。 |
| 账户与模拟交易 | 本机账号服务校验用户名和密码，会话令牌写入 `expo-secure-store`；购物车、收藏、地址、订单和活动记录按账号隔离。结算只包含在售商品，订单快照保存包装规格并仅保存在本机，不接入在线支付。 |
| Expo 本地 Kotlin 模块 | 模块源文件位于 `modules/iris-fit`，由 Expo 自动链接。模块负责原子替换目录快照和实时偏好、校验纹理、处理照片及管理预览缓存，并导出前摄实时预览视图。 |
| MediaPipe Face Landmarker | Android 依赖为 `com.google.mediapipe:tasks-vision:1.2.2`。照片试戴用 CPU `IMAGE` 模式，实时预览用 `VIDEO` 或 `LIVE_STREAM` 并支持 GPU 和 CPU。模块通过 `consumer-rules.pro` 保留 MediaPipe JNI、Protobuf 反射和 Flogger 调用栈相关类，以及 Expo 原生实时视图与事件类型。模型随应用打包，镜片纹理从云端下载并校验后缓存在手机上。照片和实时画面均在手机上处理。[模型来源、校验值及许可](../third-party/mediapipe-assets.md) · [R8 保留规则](../modules/iris-fit/android/consumer-rules.pro) |
| 相册与前摄拍照 | `IrisFit` 通过 `androidx.activity:activity:1.11.0` 打开系统选图器，并接收 Activity 重建后返回的结果。代码对选图接口保留 `expo-image-picker` 回退。照片模式的前摄拍照使用 `expo-camera`，按需申请权限。 |
| CameraX 实时预览 | 阶段 4 在 Kotlin 模块内使用 CameraX `1.6.0`。贴合优先用 `ImageAnalysis` 同步绘制分析帧与镜片；流畅优先用 `PreviewView` 显示连续画面并异步更新镜片位置。[双模式设计](architecture.md#camerax-双模式) |
| 滑轨对比与双眼细节 | Gesture Handler 处理照片和滑轨的点按及拖动。Reanimated 使用同一分隔比例更新裁切、标签、分隔线与手柄，并在两张图成功载入后揭示试戴效果。可裁切出双眼细节时默认显示近景，原图与试戴图使用同一裁切范围。PR #11 将逻辑抽为 `PhotoWipe`：既比较原图与试戴，也比较两款镜片的 A/B 擦除；并排模式最多三款，宽度足够时三列，窄屏两列加整行第三张。试戴区采用暖黑底和香槟金控件，镜片颜色用于选图导引和预览标题旁的色点。 |
| 云端目录与本地购物车 | 商品、分类、人工配置的推荐和纹理由 GitHub Pages 发布。客户端用 ETag 检查更新，下载和校验失败时继续使用有效缓存。购物车独立保存 SKU 与数量，保留下架记录并支持移除。[目录和缓存设计](architecture.md#云端目录与本地缓存) |
| 页面返回 | 底栏为商城、购物车和我的。账户子栈包含收藏、记录、订单、地址、隐私信息和登录注册。商城和购物车保留本次会话的浏览位置，详情及试戴按入口返回。相册打开前暂存商品和返回路径，用于 Activity 重建后恢复选图和导航。[页面返回](architecture.md#页面返回与浏览状态) · [选图恢复](architecture.md#相册选图恢复) |

## 开发环境

以下为阶段 1 在 macOS 上使用的构建基线。最低安装版本为 **Android 9（API 28）**，由 `expo-build-properties` 在 Prebuild 时写入 Android 配置。真机验收在 Android 16 上进行。JavaScript 依赖的解析版本见 [package-lock.json](../package-lock.json)。

| 项目 | 阶段 1 构建或验收版本 |
| --- | --- |
| Node.js / npm | `24.19.0` / `11.17.0` |
| Expo / Expo Dev Client | SDK 58（`expo@58.1.0`）/ `58.0.22` |
| React Native / React / TypeScript | `0.88.1` / `19.3.0` / `6.0.3` |
| Expo 选图 / 相机 | `expo-image-picker@58.0.10` / `expo-camera@58.0.14` |
| Expo 字体 / 启动屏 | `expo-font@58.0.12` / `expo-splash-screen@58.0.15` |
| Android Studio / JDK | `2026.2` / Homebrew OpenJDK `17.0.21.0.3` |
| Gradle Wrapper / Kotlin Gradle 插件 | `9.4.1` / `2.2.10` |
| Android SDK | 编译 API 37（`android-37.0`），目标 API 36，最低 API 28 |
| Build Tools / Platform-Tools（ADB） | `37.0.0` / `36.0.0` |
| NDK / CMake | `27.1.12297006` / `3.22.1` |
| 真机 | `NE2210`，Android 16（API 36），`arm64-v8a` |

在 Android Studio 的 SDK Manager 中检查 SDK 平台、Build Tools、Platform-Tools、NDK 和 CMake。在构建终端导出 `ANDROID_HOME` 和 `JAVA_HOME`，分别指向本机 Android SDK 和 JDK 17。如果在 Android Studio 中运行 Gradle，也将项目的 Gradle JDK 选为 JDK 17。

安装新原生依赖时用 `npx expo install` 选择与当前 Expo SDK 匹配的版本。提交依赖清单、锁文件和第三方许可，本机 SDK 路径、密钥和测试样张留在本机。

阶段 4 使用 Node.js `24.19.0` 构建时，Metro 的线程 worker 在 Release 打包阶段偶发 `EBADF`。[metro.config.js](../metro.config.js) 将 `transformer.unstable_workerThreads` 设为 `false`，切回子进程 worker。

## 真机构建和验证

如需验证账号，在另一个终端从仓库根目录运行 `npm run account:server`。服务默认监听 `127.0.0.1:8787`。在构建终端执行 `export EXPO_PUBLIC_IRIS_FIT_ACCOUNT_URL=http://127.0.0.1:8787`，再执行下方的 Expo prebuild 和构建。Prebuild 会为回环地址生成 Android 网络配置。连接测试机后，对同一设备执行 `"$ANDROID_HOME/platform-tools/adb" -s "$DEVICE_SERIAL" reverse tcp:8787 tcp:8787`。验证结束后关闭服务并移除该转发。

1. 在仓库根目录执行以下命令。使用 nvm 时，可先执行 `nvm use` 加载 [.nvmrc](../.nvmrc) 中的 Node.js 版本。

   ```sh
   export PATH="$JAVA_HOME/bin:$PATH"
   java -version
   npm ci
   npx expo prebuild --clean --platform android
   ```

   Prebuild 会重新生成根目录的 `android/`。原生模块源码保存在 `modules/`。如需用 Android Studio 调试原生代码，可打开生成的 `android/` 工程。

   PR #11 的字体以 `assets/fonts/` 下的子集 TTF 随 Metro 打包，运行时由 `useFonts` 加载并由 SplashScreen 门控；新增 `expo-font` 和 `expo-splash-screen` 原生模块后需重新构建 Debug/Release。Release APK 内可用 `unzip -l app-release.apk | grep -i ttf` 核对字体资源。

2. 在真机打开 USB 调试，通过 USB 连接开发机并在手机上接受授权。将下面的序列号替换为自己的测试机序列号。`get-state` 返回 `device` 后，将真机的 8081 端口转发到本机 Metro。

   ```sh
   DEVICE_SERIAL='你的测试机序列号'
   "$ANDROID_HOME/platform-tools/adb" -s "$DEVICE_SERIAL" get-state
   "$ANDROID_HOME/platform-tools/adb" -s "$DEVICE_SERIAL" reverse tcp:8081 tcp:8081
   REACT_NATIVE_PACKAGER_HOSTNAME=127.0.0.1 npx expo run:android --device "$DEVICE_SERIAL"
   ```

   命令会构建和安装应用，并启动 Metro。手机出现系统安装确认时，核对包名 `io.github.dowdah.irisfit` 后确认。自定义 Kotlin 模块通过项目的 Expo Dev Client 开发版加载，运行时保持 Metro 在线。验证阶段 2.3 时，请使用当前分支重新构建的 Debug APK，其中包含 `resultId` 和 `releaseTryOnResult`。修改 Kotlin 代码或原生依赖后，重新执行构建和安装。

3. 从首页推荐卡或分类列表打开商品详情，分别从详情和购物车发起试戴。用「雾感灰 · 日抛」和「极光灰 · 月抛」检查同为灰色纹理时，商品名称、价格和加购仍各自对应。再用棕色商品验证另一套纹理。用页面返回和 Android 系统返回确认回到原入口及滚动位置。从商城详情临时打开购物车，按系统返回应回到原详情。切回商城时检查分类、分类栏横向位置、推荐卡和列表位置。
4. 使用「从相册选图」或「前摄拍照」出图。正常动效下，生成状态持续到两张图完成载入，随后从原图揭示试戴效果。可裁切出双眼细节时，应先显示「双眼细节」。在照片和滑轨上各点按、拖动一次，检查手柄中心与分隔线对齐，快速抬手后停在触点对应位置。两端只显示对应图层和标签，手柄仍完整可操作。通过「查看全图」和「查看双眼细节」往返，确认分隔比例保持。点「换照片」打开相册或前摄，取消相册、退出前摄或取消相机权限弹窗后，确认预览、查看模式和分隔线保持。换入有效照片后应从中点开始，按新照片决定默认查看模式。「结束试戴」应清理预览并回到当前商品的选图界面。退出后立即试戴另一件商品，应开启独立会话。
5. 用新版调试 APK 验证相册恢复。准备一张项目内置样张的相册副本。从商城打开商品详情，经详情右上角打开购物车，再从购物车打开另一件商品的详情并发起试戴。保持选图器打开，在 Android 16 上通过 ADB 临时更改应用语言触发 Activity 重建。确认样张后，应恢复原商品并出图，随后依次返回该商品详情、购物车、原详情和商城。验证完成后恢复原应用语言并移除相册样张副本。

   ```sh
   "$ANDROID_HOME/platform-tools/adb" -s "$DEVICE_SERIAL" shell cmd locale get-app-locales io.github.dowdah.irisfit --user 0
   "$ANDROID_HOME/platform-tools/adb" -s "$DEVICE_SERIAL" shell cmd locale set-app-locales io.github.dowdah.irisfit --user 0 --locales fr-FR
   ```

   若应用当前使用法语，测试时改用其他语言。恢复时再次运行 `set-app-locales`，传回原语言标签。原设置跟随系统时，省略 `--locales`。

6. 联网同步目录并等所选商品纹理就绪。关闭 Wi‑Fi 和移动数据，保留 USB 转发与本机 Metro，再冷启动应用。首页应显示缓存目录及「离线缓存 · 点按重试」。进入试戴并点开发版的「试戴样张」应离线出图。随后点「无脸对照」，应保留旧预览和分隔比例，仍可拖动，并显示「重新选图」。在购物车调整数量并重启应用，核对本地记录。
7. 用无目录缓存的测试环境重复断网冷启，确认商城显示空态。恢复网络后点「重新连接云端」，应加载目录。另用保留目录但缺少所选纹理的测试环境冷启，恢复网络后直接在试戴页点「重试下载试戴效果」，确认出图。
8. 调大系统字体并关闭系统动画后重启应用。首次出图应直接显示中点对比。复测照片拖动、滑轨端点及全图和双眼细节切换，检查 Android 无障碍树中的滑轨范围与两侧比例。使用 TalkBack 聚焦试戴入口和滑轨，确认增减后播报两侧比例，成功加购只播报一次。完成后恢复原系统设置。
9. 在测试购物车中将同款设置为 98 件，从商品详情快速连点加购。确认只增加到 99 件，继续操作时数量、小计和合计保持原值。详情和试戴页的加购按钮禁用并显示「已达 99 件」。购物车仍显示数量 99，可以减量，「+」已禁用并提供「已达 99 件」的无障碍标签。测试后恢复原购物车。
10. 在精选画廊慢拖过半、拖回、连续快滑，并点按和横拖分页点。核对分页指示随卡片移动，落位后确认款式，打开详情后返回同一款。关闭系统动画复测半页切换和点按直跳。使用较长的测试推荐目录验证数字分页、目录重排及移除当前款。使用 TalkBack 检查落位后的选中状态。完成后恢复原目录及系统设置。
11. 验证 PR #11 的商城和购物车界面。打开筛选或输入首字时，精选画廊应保留当前款。点「查看结果」后面板收起并定位到结果，零结果时可返回全部商品。检查详情的包装标签、核心参数和底部收藏，选择多规格商品时核对价格与加购规格。进入购物车核对件数和「清空」，分别点取消和确认，再用空态入口返回商城。
12. 在「我的」检查资料卡昵称编辑、收藏和记录计数、地址数量、退出登录与登录恢复。收藏页选择两款以上发起对比，检查双款擦除、三款并排和原图对比，在 360 dp 与约 411 dp 下核对并排列数。购物车选择地址后模拟下单，核对订单收据、订单列表筛选、取消与再次加购。以 130% 字体和关闭系统动画复测相关界面，用 TalkBack 操作详情收藏，完成后恢复设备设置。

调试 APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

构建脱离 Metro 的独立 Release APK（`arm64-v8a`，沿用当前 `signingConfigs.debug`）并验证：

1. 确保终端已按上文导出指向 JDK 17 的 `JAVA_HOME`（并将 `"$JAVA_HOME/bin"` 加入 `PATH`），在干净原生工程上编译 Release APK：`EXPO_NO_TELEMETRY=1 npx expo prebuild --clean --platform android`，随后执行 `EXPO_NO_TELEMETRY=1 ./android/gradlew -p android :app:assembleRelease -PreactNativeArchitectures=arm64-v8a`，产物位于 `android/app/build/outputs/apk/release/app-release.apk`。
2. 脱离开发机与 Metro 验证前先确认 `adb -s <device> reverse --list` 为空；安装 APK 前按需清理应用数据（`pm clear io.github.dowdah.irisfit`）以测无缓存冷启动与联网首次同步，随后关闭网络并开启飞行模式复测缓存离线冷启动、离线换款试戴与购物车持久化。
3. 验证阶段 4 时，从商品详情和购物车进入「试戴」。冷启后检查照片试戴与实时预览的调试控件均已隐藏。在实时模式验证默认设置、两种模式各自搭配 GPU 和 CPU、对比原眼、前后台恢复、权限拒绝与重新授权，以及强制停止后偏好保留。检查 1.3 倍字体和阿拉伯语 RTL 布局。用系统相册中的单人正脸照出图，切换全图、调节分隔比例，再切到实时并返回，确认全图和比例仍保留。复测前摄拍照打开及取消，并恢复测试前的设备设置。

## 阶段 1 实测结果

- Android 16 真机通过相册、前摄实拍、拖动对比、切款及异常流程验收。一次相册导入后切换两次镜片，日志共记录一次推理。选图时开启「不保留活动」，Activity 重建后也能恢复照片并出图。
- 首轮固定样张离线冷启动测试中，模型初始化约 150 毫秒，检测约 58 毫秒，首张试戴图约 1.12 秒显示。
- 阶段 1 通过干净 Prebuild、APK 随包模型校验、TypeScript 和 Expo Doctor 20/20 检查。 [阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3)

## 阶段 2 实测结果

- 阶段 2 零新增原生依赖与 Kotlin 改动，通过 `npx tsc --noEmit`、4 组临时隔离纯逻辑单测（目录筛选/`lensId` 切换与购物车逻辑/持久化校验）、`npx expo install --check`、Expo Doctor `20/20` 及 Android 离线 JS bundle + 纹理资产导出校验。
- 在同一台 Android 16 真机（`NE2210`）通过 Metro 实测验证商城首页推荐与分类过滤、商品详情携 `lensId='brown'` 进入试戴首图渲染（`detectMs=87`、`firstImageMs=1255`）、切款灰色并拖动对比（`composeMs=505` 无二次检测）、无脸对照、结束试戴，以及购物车增减/移除/清空与 `am force-stop` 强杀冷启动后的数据保留。

## 阶段 2.1 实测结果

- Android 16 真机通过 Metro 验证了首页轮播和分类切换、详情页加购反馈、购物车金额与数量更新及重启后的持久化。
- 使用内置样张验证全图与双眼细节、拖动对比、切换查看范围时保留分隔线位置。换成无脸样张或结束试戴后，双眼细节入口随预览清除。
- 商品级试戴通过 Android 16 真机验证。两款灰色商品各自显示正确的价格和加购归属，棕色商品生成棕色预览。验证了详情与购物车的返回行为、前摄返回、相册取消及快速退出重进。
- 在系统选图器保持打开时触发 `MainActivity` 销毁和重建。确认样张后恢复「极光灰 · 月抛」并出图，返回购物车。移除待恢复记录后重试，应用回到商城。该版本通过 TypeScript 检查、Android JS bundle 导出和 Gradle 调试构建并装机验证。
- [PR #5](https://github.com/dowdah/iris-fit-android/pull/5) 合入主分支前完成两轮独立审查，修复选图恢复写入/清理竞态与交互无障碍细节，通过 TypeScript、Gradle Kotlin 模块编译、Android JS bundle 导出及隔离纯逻辑单测后以 squash merge 合入 `main`（该审查修复提交未重新装机复测）。

## 阶段 2.2b 实测结果

在 Android 16 实体机 `NE2210` 上使用 Debug APK 和 USB 转发的 Metro 完成以下验收。

| 场景 | 实测结果 |
| --- | --- |
| 首次同步与上新 | 无缓存联网冷启同步 `2026-12-01.1`，落盘灰、棕纹理并出图。部署 `2026-12-01.2-test` 后，下拉刷新新增第 5 个分类「星光派对」和商品「翡翠星眸 · 日抛」。横向分类切换、加购和新纹理试戴通过。 |
| 离线与重连 | 有缓存断网冷启能浏览目录并离线出图。无缓存断网冷启出现商城空态，恢复网络后点按重试同步 5 款。仅缺少一款纹理时，可重连后在试戴页下载并自动重试已选样张。 |
| 缓存与完整性 | 模拟纹理写入和目录写入失败时，旧目录逐字节保留，旧款仍可离线出图，解除故障后重试成功。HTTP 304 未重写目录快照，并清理了人工放置的孤立测试文件。PNG 头和摘要正确但像素数据损坏的合成纹理被拒绝。 |
| 购物车与返回 | 在售记录和下架测试记录同屏展示，下架记录可单独移除，移除结果已落盘。商城同一会话内保留分类、分类栏横向位置、推荐卡和列表位置，购物车与详情保留滚动位置，临时打开购物车可返回原详情。隐藏页面的触摸和 Android 无障碍树检查通过。 |
| 试戴与选图恢复 | 取消前摄、相册或相机权限弹窗时保留试戴预览、查看模式与分隔线，换图或结束试戴时复位。选图期间触发 `MainActivity` 重建后，断网可恢复「翡翠星眸 · 日抛」出图并返回购物车。使用 Android 原生选图器另验证了「商品详情 → 购物车 → 原商品详情 → 商城」的逐级返回。 |

阶段内通过了 Expo 依赖检查、Expo Doctor 20/20、干净 Prebuild、Gradle Debug 构建和装机。最终独立复审 `8e107b3` 未发现 P0 或 P1，TypeScript、差异空白检查、Android JS 导出和 4 组隔离回归均通过。合并时 PR 无 GitHub Checks，阶段代码以 `37baf71` 合入 `main`。[PR #6 验收与审查记录](https://github.com/dowdah/iris-fit-android/pull/6)

启用 TalkBack 后检查了详情无障碍树，系统通知权限弹窗打断连续读屏遍历。厂商选图器有一次临时 JPEG 读取失败，已用经校验的公开 PNG 和 Android 原生选图器完成重建验收。截至 2026-12-01，线上测试目录回落至 4 款的发布联测仍待执行，孤立文件清理已通过人工测试文件验证。

## 阶段 2.3 实测结果

2026-12-01 在 Android 16 实体机 `NE2210` 上，使用现有 Debug APK、USB 转发的分支 Metro 和项目内置样张验收提交 `d3e6d96`。

| 场景 | 实测结果 |
| --- | --- |
| 对比滑轨 | 点按左右端点及拖到中间位置均通过。原图占 0% 时只显示「试戴」，原图占 100% 时只显示「原图」，两端手柄均完整可见。Android 无障碍树在两端及中间均保留 48 dp 高的可调节节点，并提供两侧比例。 |
| 双眼细节与换图 | 样张出图后默认显示双眼细节。全图与双眼细节往返保留同一分隔比例。从「换照片」打开系统相册后取消，或进入前摄后退出，均保留预览、查看模式和分隔比例。 |
| 失败与退出 | 「无脸对照」清除旧预览并提示换图。「结束试戴」回到选图界面，重新出图后分隔线回到中点。系统返回可回到发起试戴的商品详情。 |
| 大字号与关闭动画 | 系统字体设为 1.3 倍且关闭系统动画后，快速拖动照片停在抬手位置，两端及全图与双眼往返均通过。测试后恢复原系统设置。 |

TypeScript 检查、差异空白检查、Android JavaScript bundle 导出和 Impeccable 0.1.5 扫描通过。

随后在同一台 Android 16 实体机上，使用现有 Debug APK 和项目内置样张复测双眼出图与滑轨原型（`6abfb2d`）。

| 场景 | 实测结果 |
| --- | --- |
| 首次出图 | 录屏显示生成状态持续到照片载入完成，随后从原图揭示试戴效果并停在 50% 对比位置。 |
| 拖动与切换 | 双眼和全图共七处截图测点的手柄中心与分隔线横向像素差均为 0。快速拖动抬手即停，两端手柄完整，切换查看范围保留分隔比例。 |
| 换图与复位 | 系统相册取消和关闭前摄权限弹窗都保留 75% 原图的预览。「无脸对照」提示换图，结束后重新出图回到中点。 |
| 大字号与关闭动画 | 1.3 倍字体、系统动画关闭时，首帧直接显示中点对比。快拖及全图和双眼切换通过。Android 无障碍树中的滑轨触控区高 48 dp，报告两侧比例。测试后恢复原系统设置。 |

这轮原型通过 TypeScript 检查、差异空白检查和 Android JavaScript bundle 导出。

随后在同一台 Android 16 实体机上安装新版 Debug APK，验收界面完善提交 `6d476d9` 与 `8a0b347`。

| 场景 | 实测结果 |
| --- | --- |
| 换图和清理 | 无脸样张失败后，旧预览保持在 75% 原图，仍可拖动和切换查看范围。快速换图时，过期结果未覆盖当前预览。成功换图回到 50%，结束试戴后清理了预览文件。 |
| 加购上限 | 同款从 98 件快速连点，只增加到 99 件并持久化。详情的加购按钮显示「已达 99 件」。购物车保留数量 99，禁用「+」，并在无障碍节点上提供上限提示。购物车加减触区为 48×48 dp。复验了详情和购物车的试戴返回路径。 |
| TalkBack | 聚焦试戴入口和对比滑轨。从 50% 调整到 60% 后调回，播报两侧比例。一次成功加购只发出一条读屏公告。 |
| 大字号与关闭动画 | 1.3 倍字体、关闭系统动画时，首次出图直接显示中点；拖动和全图、双眼切换通过。测试后恢复系统设置。 |

本轮通过 TypeScript、差异空白检查、3 项隔离逻辑检查、Android JavaScript bundle 导出和 Kotlin Debug APK 构建及安装。

精选画廊和合并前修复在同一台 Android 16 实体机上分轮回归。调试 APK 通过 USB 转发从 Metro 加载各轮代码。

| 提交 | 真机验证范围 |
| --- | --- |
| `547efb4` | 慢拖过半、拖回、连续快滑、点按和横拖分页点、详情返回及关闭系统动画。逐帧核对拖回时卡片与分页点在同一帧停止变化。数字分页过半更新，目录重排按商品 ID 保留当前款，移除后选最近有效款。TalkBack 核对了分页焦点和选中状态。 |
| `956f705` | 1080 px、440 dpi 下使用 15 款测试目录，滑至第 7 款，从详情和试戴返回仍确认第 7 款。数字「下一款」可翻页，显示宽度变化后仍定位第 12 款。1080 px、352 dpi 下点按四款目录的末页，卡片和选中态一致。阿拉伯语布局下点按首末分页点，均定位到对应商品。无脸样张失败后仍保留当前镜片的旧双眼预览。 |
| `956f705` | 通过 UiAutomation 发送 Android 原生无障碍向左、向右滚动动作，确认从第 7 款到第 8 款再返回第 7 款。此轮验证了动作和节点状态。TalkBack 焦点及语音反馈的实测范围见前两轮记录。 |
| `0d7182b` | 在默认和阿拉伯语布局下用内置样张检查双眼对比。无障碍节点报告 50%、21%、0%、100%。截图核对原图在左、试戴在右，50% 和 21% 时手柄中心与分隔线的横向差不超过 1.5 px。 |

目录更新纹理时换图失败的恢复与缓存释放已通过隔离测试。详情、购物车和旧版相册恢复记录的逻辑检查通过。阶段 2.3 的厂商选图器未能可靠识别测试样张，选图期间的 Activity 重建仍待该阶段真机复验。

最终候选 `0d7182b` 通过 TypeScript、差异空白检查、Android JavaScript bundle 导出和离线 Debug APK 构建。两位独立 Agent 复审均未发现 P0 或 P1。GitHub 未上报该候选的 Checks。2026-12-01，阶段 2.3 以 `a0c6892` squash 合入 `main`。[PR #7](https://github.com/dowdah/iris-fit-android/pull/7)

### 阶段 2.3 已知问题

- **P2 · 横拖被系统取消后，确认页可能滞后。** Android 在画廊已开始横拖后发出 `ACTION_CANCEL` 时，React Native 横向列表可能缺少拖动结束事件。随后通过原生无障碍动作或焦点滚动移动画廊，卡片和视觉页码会更新，已确认商品及读屏选中状态可能停在原款。点按分页控件或完成一次正常横拖可恢复。已通过源码核对和合成事件复现，尚未在真机复现，当前仅记录。[精选画廊分页机制](architecture.md#精选画廊分页)

## 阶段 3 实测结果

阶段 3 在分支 `feat/stage-3-release-proguard` 完成脱离 Metro 的 `arm64-v8a` 独立 Release APK 构建与全量真机验收（基线分支 `main` `12c8821` 已通过 `npm run typecheck`、`npx expo install --check` 与 `npx --yes expo-doctor` 20/20 校验），已随 [PR #8](https://github.com/dowdah/iris-fit-android/pull/8) 合入 `main`（`c13133e`）：

- **R8 消费者混淆修复**：初次开启 R8 构建在真机相册试戴时触发 `IrisFitTryOn: status=error totalMs=303 decodeMs=254 initMs=43`。定位原因为 `com.google.mediapipe:tasks-core:1.2.2` 与 `tasks-vision:1.2.2` 未打包内置 `proguard.txt`，R8 裁剪或混淆了 MediaPipe JNI 框架类与 Protobuf `GeneratedMessageLite` 反射成员，并将 Flogger `StackBasedCallerFinder.findLoggingClass` 内联进 `FluentLogger.forEnclosingClass()` 导致 `Graph.<clinit>()` 抛出 `IllegalStateException: no caller found on the stack`。在 `modules/iris-fit/android/consumer-rules.pro` 补充保留规则并在 `modules/iris-fit/android/build.gradle` 导出 `consumerProguardFiles 'consumer-rules.pro'` 后，`configuration.txt` 与 Release 运行时均验证通过。
- **独立 APK 构建与静态核对**：`npx expo prebuild --clean --platform android` 配合 `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a`（沿用 `signingConfigs.debug`）构建通过（耗时 `1m 6s`），产物 `android/app/build/outputs/apk/release/app-release.apk` 体积为 `56,767,343` 字节，SHA-256 为 `fb2e96bf15f1c42af5386c5a460dcdaef66ee7ba99cbf099e84372f0dcebf291`。包内 `assets/index.android.bundle` 为 `Hermes JavaScript bytecode, version 99`，`assets/irisfit/face_landmarker.task` SHA-256 为 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`，不包含 `assets/irisfit/fixtures/`，原生库仅含 `lib/arm64-v8a/`；`aapt2` 核对包名为 `io.github.dowdah.irisfit`，`minSdkVersion` 为 28、`targetSdkVersion` 为 36，未启用 `android:debuggable`、`android:usesCleartextTraffic` 与 `RECORD_AUDIO`。
- **专用实体机脱离 Metro 实测（`1806aaaa`，`NE2210`，Android 16 / SDK 36，`arm64-v8a`，全程 `adb reverse --list` 为空）**：
  - **联网首次同步与缓存校验**：`pm clear` 后冷启动耗时 `474 ms`（`LaunchState: COLD`）直达商城，无 Dev Launcher / Dev Menu；成功同步线上目录 `2026-12-01.5`（`etag="6b0e9cee-2277"`，6 分类、4 推荐、9 款商品、7 张镜片），`irisfit-catalog.json`（`6855` 字节，inode `876522`）及全部 7 张 `<sha256>.png` 落盘校验通过；联网刷新命中 HTTP 304，缓存 inode 与 mtime 保持不变。
  - **独立包试戴与边界回归**：Release 包无调试 fixture 按钮；相册选入 `sample_face.png` 试戴成功（`status=ok totalMs=1207 decodeMs=259 initMs=98 detectMs=55 composeMs=793`），默认进入眼部特写；滑轨 `0%` / `100%` / `75%` 与全图切换保持比例；相册取消与相机权限拒绝均保留当前 `75%` 预览；`no_face.png` 返回 `status=no-face`（`totalMs=203 decodeMs=175 detectMs=26`），界面提示「未检测到人脸，请换一张单人照片。」（无调试错误码）并保留预览；`sample_face_exif_rot90.jpg` EXIF 旋转校正后正立出图（`totalMs=885`）；「结束试戴」清理 `cache/irisfit-try-on/`；加购 2 款持久化 `¥297.00`。
  - **飞行模式离线冷启动与二次重启**：开启飞行模式、关闭 Wi-Fi 与移动数据并 `am force-stop` 后冷启动耗时 `497 ms`，立即展示本地缓存目录、纹理与「离线缓存 · 点按重试」，离线触发重试后 `irisfit-catalog.json` SHA-256 保持 `824ae570477680df23e3739aeeb8b81127c0fdabe424663df3b200a61f7262a6` 不变；离线连续完成双款试戴（`写轮眼` `totalMs=1105`、`翡翠星眸 · 日抛` `totalMs=971`）；离线修改购物车至 4 件（`¥396.00`）并二次 `am force-stop` 冷启动（`548 ms`）后目录与购物车状态完整保留。
  - **断网异常恢复与 Activity 重建**：无缓存离线冷启动展示空态「暂未获取到云端商品目录」「重新连接云端」与「连接失败 · 点按重试」，恢复 Wi-Fi 重试后同步 `2026-12-01.5` 与 7 张镜片；离线删除单张纹理后试戴页提示「重试下载试戴效果」，重连网络重试补齐 7 张纹理并试戴成功（`totalMs=1121`）；在「商城 → 翡翠星眸详情 → 购物车 → 写轮眼详情 → 照片试戴」打开选图器期间离线切换应用语言触发 `wm_on_destroy_called` / `wm_on_create_called`，选图返回后离线恢复试戴出图（`totalMs=830`）并逐级返回至商城。
- **用户侧自测**：将 `android/app/build/outputs/apk/release/app-release.apk` 按同源副本重命名交付为 `iris-fit-android-1.0.0-arm64-release.apk`（同为 `56,767,343` 字节，SHA-256 `fb2e96bf15f1c42af5386c5a460dcdaef66ee7ba99cbf099e84372f0dcebf291`）后，用户反馈 APK 自测通过。

## 阶段 4 实测结果

2026-12-02 在 `NE2210`（Android 16，API 36）上使用脱离 Metro 的 `arm64-v8a` Release APK 完成 R1–R5。构建提交为 `10e8aea`。APK 沿用项目调试签名，签名 v2 校验通过。包内含 Hermes v99 bundle 和 Face Landmarker 模型，原生库仅含 `arm64-v8a`，最低 API 28，目标 API 36。清单声明相机权限，未声明录音权限或启用 `debuggable`，包内无调试样张。R8 配置保留 `IrisFitLiveTryOnView` 和 `LiveStatusEvent`，真机验证了原生视图和事件工作正常。TypeScript、Expo Doctor 20/20、差异空白检查与相机帧格式、步长及缓冲边界的 Kotlin 隔离检查通过。[PR #9](https://github.com/dowdah/iris-fit-android/pull/9)

| 场景 | Release 真机结果 |
| --- | --- |
| R1 · 冷启与默认模式 | `adb reverse --list` 为空，覆盖安装后冷启直达商城。照片页无调试样张按钮，实时页无调试徽标。首次打开实时预览仅初始化一次 `VIDEO + GPU`。 |
| R2 · 四种组合与前后台 | 贴合优先和流畅优先分别使用 GPU、CPU 均能初始化。对比原眼、恢复镜片和后台切回复测通过。在同一进程连续进出流畅模式 12 轮，日志持续收到分析帧。 |
| R3 · 权限与偏好 | 强制停止后冷启，保留流畅优先和 GPU 选择。模拟相机权限拒绝后出现照片模式回退提示，从系统设置重新授权后，在同一应用进程恢复实时前摄。 |
| R4 · 大字号和 RTL | 1.3 倍字体、关闭动画及阿拉伯语 RTL 下，实时模式切换和对比控件可访问。测试后恢复设备设置。 |
| R5 · 照片试戴回归 | 默认图库选入公开人像 PNG，成功出图（`status=ok`，`totalMs=1708`）。双眼细节、全图和滑轨均可用。切到实时再返回后，保留全图及原图 81%、试戴 19% 的分隔位置。照片前摄打开及取消通过，冷启确认购物车为空。 |

| 构建提交 | 验收范围 | APK SHA-256 |
| --- | --- | --- |
| `10e8aea` | 上表 R1–R5，两个独立复审均为 0 P0、0 P1 | `df252b465469db355cb2a14b769b79383643430b9b7cb272003c7659b3997462` |
| `dc5d9c3` | 入口文案更新后重新构建和签名。真机复验首页与详情说明、详情与购物车按钮及无障碍节点、两条返回路径和照片／实时切换。临时加购项已移除。 | `4794fb9a6d1e5be9b072a3099f1986307bfabbceb96ce879e12e3e39c8ec8ea2` |

上表各 APK 的构建产物、交付副本和测试时的设备安装包摘要一致。用户确认 `dc5d9c3` 对应的新版 arm64 Release APK 实测通过，PR #9 已 squash 合入 `main`（`844b5d7`）。

### 阶段 4 已知问题

- **P2 · 严重相机错误后的重试入口。** 阶段 4 中切换 GPU 或 CPU 可能隐藏重试入口。阶段 5.1 已修复。
- **P2 · CPU 持续初始化失败。** 阶段 4 中 MediaPipe 可能在后续分析帧上反复尝试初始化并报告错误。阶段 5.1 已修复。 [两项 P2 的回归结果](#阶段-51-实测结果)
- **单脸跟踪。** 实时检测上限为一张脸，当前不提供多人入镜提示。

## 阶段 5.1 实测结果

2026-12-02 在专用机 `1806aaaa`（OnePlus NE2210，Android 16）完成 Debug 故障注入和独立 Release 回归。构建提交为 `d59c30c`，`b60058b` 补充了脚本的实时日志采集命令。TypeScript、差异空白、脚本语法和 8 项 Kotlin 单元测试均通过。

| 场景 | 验收结果 |
| --- | --- |
| Debug · 相机绑定失败 | GPU→CPU 和 CPU→GPU 各验证一次。切换后故障提示和「重试」均保留。点按后新增一次相机绑定，绑定成功后按当前偏好初始化推理。 |
| Debug · CPU 初始化失败 | 两种渲染模式各验证主动选择 CPU 和 GPU 失败后回退 CPU，共四组。每组连续至少五帧未触发新的初始化。点「重试」后检测器恢复，沿用当前相机绑定。 |
| Release · 两种渲染模式与 GPU／CPU | 四种组合均收到分析结果。单独切换推理方式不重绑相机，切换渲染模式重绑一次。「对比原眼」、前后台恢复和连续进出实时预览 12 轮均通过。 |
| Release · 权限与偏好 | 强制停止并冷启动后保留流畅优先和 CPU。撤回权限后显示提示，从系统设置重新授权并返回后，同一应用进程恢复前摄。 |
| Release · 照片试戴 | 系统标准选图器导入公开 PNG 后出图。全图视图及原图 87%、试戴 13% 的分隔位置在实时与照片往返后保留。打开照片前摄后按系统返回保留预览，「结束试戴」回到选图界面。 |

带 R8 的 `arm64-v8a` Release APK 已脱离 Metro 覆盖安装，构建产物和设备安装包的 SHA-256 均为 `2c9644c461fec3ed8235beb3c23d524690d77daa860f1d4a5a63e3d00128a10c`。签名 v2 校验通过。包内包含 JavaScript bundle 与随包模型。调试样张和故障注入入口仅随 Debug 包打包。

四种组合的短时跟踪更新频率为 17–28 Hz，原生照片出图耗时为 1421 毫秒。采样用于确认处理链路持续输出。设备负载、画面和暖机条件未统一，阶段 4 和 5.1 的数据无法用于判定性能变化。

### 实时预览故障回归

生成 Android 工程后，在仓库根目录执行 Kotlin 回归和 Debug 构建。

```sh
./android/gradlew -p android :iris-fit:testDebugUnitTest
./android/gradlew -p android :app:assembleDebug -PreactNativeArchitectures=arm64-v8a
```

在专用机启动 Debug 包并进入商品的试戴页。用 `sh scripts/live-preview-fault.sh watch` 持续采集日志，按对应场景设置渲染模式及推理偏好，再切回照片模式准备注入。触发标记在下一次对应操作时消耗。

- 相机失败使用 `sh scripts/live-preview-fault.sh arm camera`。进入实时后切换推理方式，确认故障和重试入口保留，再点重试并核对绑定日志。分别验证 GPU→CPU 与 CPU→GPU。
- CPU 初始化失败使用 `sh scripts/live-preview-fault.sh arm cpu`。验证 GPU 回退后 CPU 也失败时，选择 GPU 并使用 `sh scripts/live-preview-fault.sh arm gpu cpu`。进入实时后核对至少五帧无新增初始化，点重试后核对原相机绑定仍有效。两种渲染模式均需覆盖。
- 用 `sh scripts/live-preview-fault.sh clear` 清除剩余标记。 [专用机复现脚本](../scripts/live-preview-fault.sh)

## 阶段 5.2–5.4 实测结果

`196e84b` 的独立 Release 在专用机 `1806aaaa` 覆盖安装。选图期间同一进程内重建 Activity 后恢复原商品和照片，返回栈依次还原详情、购物车、上一详情和商城。商城推荐项和详情滚动位置在会话内保留。取消选图、无脸替换及照片与实时往返均保留有效预览。结束试戴后确认预览文件已释放。

既有目录、镜片、已加购商品和实时偏好在覆盖安装前后摘要相同。真机通过缓存离线冷启、无目录缓存首次联网、已有目录缺失纹理的补下载。目录操作期间用于验证隔离的照片缓存探针仍在。候选目录失败、并发刷新、旧恢复记录、两层图片加载失败和购物车数量上界由自动化回归覆盖。

## 阶段 5.5 集成验收

最终 Release 从 `75ae8b0` 干净 Prebuild 后构建，包名仍为 `io.github.dowdah.irisfit`、版本仍为 `1.0.0`，保留原调试签名。Expo 配置启用 R8，自适应图标由 PNG 前景和暖黑背景组成，备用 PNG 用于普通图标。资源在简体中文系统显示「美瞳馆」，英文和默认显示 `Iris Fit`。应用界面、TalkBack 文案和商品信息继续使用中文。

20 项架构测试、11 项 Kotlin 测试、TypeScript 和差异空白检查通过。依赖测试覆盖导航和 UI、目录和购物车、原生验图和照片会话三条边界。专用机 Debug 复验 6 组相机绑定与推理初始化故障。两类重试分别重绑相机和重建推理。

带 R8 的 `arm64-v8a` Release 随包附带 JavaScript bundle 和模型，包内检查确认调试样张与故障注入入口仅随 Debug 打包。APK 签名 v2 校验通过，归档与装机包 SHA-256 为 `0c7da0733563ad41736fb061aec6897b079d2eeea43e45f25802e231e3ba31da`。

同一份 Release 在简体中文和英文系统下均通过桌面图标启动。阶段 4 APK 写入的目录、购物车、纹理与实时偏好在覆盖安装及离线冷启后可读。联网后补下载的纹理与原文件摘要一致，无目录缓存时可重新获得完整目录和镜片。四种实时组合均输出分析结果，原眼对比、前后台恢复和连续进出 12 轮通过。强制停止后保留流畅优先／CPU。权限撤回后出现授权提示，从系统设置恢复后，同一应用进程重新启用前摄。选图期间同进程 Activity 重建后恢复原商品和多层返回路径，普通浏览保留所选推荐卡与详情滚动位置，全图与 87%／13% 分隔比例在照片与实时往返、取消选图、无脸换图和前摄系统返回后均保持，结束试戴释放原生预览，购物车直接试戴与加购持久化（2 件、¥198.00）验证后恢复空购物车。

阶段 4 Debug（`844b5d7`）与阶段 5 Debug 在同一台设备及固定画面下，每个组合各取三次暖机后的更新频率。下表为三次样本的中位数，并附阶段 5.5 Release 的短时单次样本。

| 实时组合 | 阶段 4 Debug | 阶段 5 Debug | 阶段 5.5 Release 单次 |
| --- | --- | --- | --- |
| 贴合优先 · GPU | 26 Hz | 26 Hz | 26 Hz |
| 贴合优先 · CPU | 25 Hz | 22 Hz | 27 Hz |
| 流畅优先 · GPU | 21 Hz | 20 Hz | 20 Hz |
| 流畅优先 · CPU | 15 Hz | 16 Hz | 19 Hz |

首图使用同一台设备、同一张公开 PNG 和系统标准选图器，记录每次进程冷启后的原生出图耗时。阶段 4 Release 为 1588、1412、1439 ms，中位数 1439 ms。阶段 5.5 Release 为 865、941、1059 ms，中位数 941 ms。短时采样记录本次处理速率。长期性能和人脸跟踪精度需要单独测量。

在专用机运行集成测试前，执行 `npm run typecheck`、`npm run test:architecture` 和 `./android/gradlew -p android :iris-fit:testDebugUnitTest`。同步检查 R8、图标和本地化资源应从干净 Prebuild 生成。阶段 5 经独立审查（0 P0、0 P1，PR 无配置远端 Checks），已通过 [PR #10](https://github.com/dowdah/iris-fit-android/pull/10) squash 合入 `main`（`695b6ec`）。

## 阶段 PR #11 界面与交易验收

### 界面与交易首轮

- 提交 `2c1247d` 与 `a04b42f` 完成语义设计 token、Archivo 子集字体、共用 UI 组件、push/Tab 转场、BottomSheet、三入口底栏、账户/收藏/记录/地址/订单/结算页面，以及款式对比的 A/B 擦除、自适应并排和原图对比。
- `npm run typecheck`、73 项 `test:architecture`、`git diff --check` 通过。`npx expo-doctor` 19/20，仅报告既有的 `expo 58.1.0`（期望 ~58.1.1）与 `expo-file-system 58.0.15`（期望 ~58.0.16）patch 差异。
- `arm64-v8a` Release 构建约 55 MB，APK 内 `res/*.ttf` 含两套 Archivo 子集；安装到专用机 `1806aaaa`。
- 真机验证：账户页与设置 BottomSheet；360 dp 下并排为两列加整行第三张，临时密度 560（约 411 dp）下为三列；双款擦除、三款并排、原图对比与 A/B 交换；收藏/记录/地址空态；模拟下单后的订单收据、订单列表筛选与收据卡；130% 字体和关闭动画。截图存于本机 `doc/local/ui-refresh-evidence/`。
- 未复验：RTL（`debug.force_rtl` 在未切换系统语言/重启时未生效；代码使用 `start/end` 与 `I18nManager`）、TalkBack 新组件焦点顺序、订单取消/再次加购的完整真机路径。
- 设备已恢复密度、字体、动画缩放和 RTL 设置，测试样张已删除；测试地址/订单/购物车/试戴记录仍在应用数据中，`pm clear` 被系统权限拒绝，未用 root 强清。

### 用户验收的界面试用版

Android 16 真机安装了与原应用并存的 ARM64 Release 试用包 `io.github.dowdah.irisfit.pr11`。用户确认界面，最终源码对应 `1772784`。[PR #11](https://github.com/dowdah/iris-fit-android/pull/11)

- 商城验证了筛选开合、连续点按、搜索首字、键盘遮挡时露出搜索框，以及零结果跳转。筛选期间保留当前推荐款。
- 商品详情验证了固定规格标签和核心参数、底部收藏切换，以及多规格选项位置、包装与价格同步、按所选规格加购。多规格使用试用包的临时本机目录样本，验收后恢复原缓存。
- 「我的」验证了访客昵称编辑、快捷入口和收货地址计数、已登录时的退出入口与确认，以及账号服务断开后的恢复提示和重试。购物车最终版验证了有商品与空车布局、取消与确认清空，以及从空态返回商城。
- 界面试用轮次验证了 360 dp、130% 字体、关闭动画，以及 TalkBack 定位并双击切换详情收藏。测试后恢复了设备设置。TypeScript、73 项架构回归和差异空白检查通过。

参考 [Expo 本地 Android 构建](https://docs.expo.dev/guides/local-app-development/) · [自定义原生代码](https://docs.expo.dev/workflow/customizing/) · [MediaPipe Android 示例](https://github.com/google-ai-edge/mediapipe-samples/tree/main/examples/face_landmarker/android)
