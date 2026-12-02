# 系统架构

Iris Fit Android 从静态站点同步美瞳商城目录，在手机上完成照片试戴、前摄实时预览和购物车持久化。本文描述目录与导航、两种试戴流程及其原生接口。

## 模块与数据归属

| 模块 | 职责 |
| --- | --- |
| React Native 界面与路由 | `App.tsx` 组合目录、购物车与试戴界面。`src/navigation.ts` 定义底栏与路由类型，负责返回栈和返回路径校验。试戴偏好由试戴设置模块管理。 |
| 商品目录与纹理 | `catalogSync` 管理 ETag、候选快照、回退和纹理状态。React Provider 订阅可用状态，为商城、详情和试戴提供商品查询及已验证纹理。 |
| 购物车 | `src/cart/` 保存商品 ID 和数量，通过临时文件写入后覆盖 `Paths.document/irisfit-cart.json`。在售商品及整数分价格由应用入口传入，数量和金额上界由目录与购物车共用的业务规则定义。 |
| 照片入口与会话 | 系统选图器和 `expo-image-picker` 回退的结果统一为选中、取消或失败。前摄拍照由 `expo-camera` 提供。照片会话持有当前输入、候选预览、已提交结果和释放顺序。 |
| Android 试戴模块 | Expo Kotlin 桥导出原生接口。`AppSnapshot` 原子替换目录与实时偏好，`LensTextureStore` 负责镜片路径、校验及解码，`TryOnRenderer` 负责照片识别与合成，`PhotoPreviewCache` 按渲染器分配预览目录。 |
| 前摄实时预览 | `LiveTryOnStage` 管理权限、实时设置和原眼对比。`LiveCameraController` 持有 CameraX 用例和监听器，`LiveEyeTracker` 处理分析帧，`LiveInferenceSession` 管理检测器。`IrisFitLiveTryOnView` 协调状态并更新画布。 |

## 云端目录与本地缓存

- GitHub Pages 发布 `schemaVersion: 1` 的静态 JSON，包含目录版本、商品、分类、首页推荐顺序和纹理地址与摘要。客户端校验商品及分类引用、整数分金额以及纹理 URL 和 SHA-256。金额校验确保按各商品的最大加购数量合计后仍可逐分准确显示。[云端目录](https://iris-fit.dowdah.com/v1/catalog.json)
- 应用冷启动先读取并校验本地目录，再请求云端。商城可下拉或点同步状态重试。快照有 ETag 时，请求携带 `If-None-Match`。收到 HTTP 304 后继续使用快照，并检查和补下载缺失纹理。快照保存目录、ETag 和抓取时间，由 Kotlin 通过同目录临时文件同步写入后原子替换 `Paths.document/irisfit-catalog.json`。
- 首次取到有效目录时先保存并展示商品，再下载缺失纹理。已有目录时，候选目录引用的纹理全部就绪后才换入新版本。请求、校验或写入失败时保留已有快照及可用纹理。无有效缓存时，商城显示空态并提供联网重试。商品目录与镜片 PNG 由云端提供，识别模型随应用打包。
- 纹理存放在 `Paths.document/irisfit-lenses/`，新缓存以完整摘要命名为 `<sha256>.png`，仍可读取通过验证的早期开发缓存 `<lensId>-<hash8>.png`。下载过程限制字节数，写入临时文件并校验后移入缓存。同一摘要复用进行中的下载。目录同步后会尝试清理未被当前目录引用的旧文件，在途下载受保护。纹理缺失时，可在试戴页重新下载。
- 并发刷新复用同一个请求。单独重试纹理时，结果按目录身份核对，过期结果不会覆盖当前目录。镜片验图由纹理存储组件处理，照片试戴文件由照片预览缓存管理。
- 购物车和目录分别持久化。目录暂不可用时保留加购记录，等待同步。有效目录中找不到的商品显示为「已下架」，保留原数量并支持移除，合计只包含在售商品。购物车和目录读取完成后才允许加购。
- 每次加购按最新数量判断结果，同款最多 99 件。成功后，按钮短暂显示「已加入」，触发一次触觉和一条读屏公告，并提供「去购物车」入口。达到上限后，详情和试戴页的加购按钮禁用并显示「已达 99 件」。购物车行继续显示数量 99，保留减量操作并禁用「+」。数量的无障碍标签附带「已达上限」，「+」的无障碍标签包含「已达 99 件」。超过上限的操作不改数量、小计或合计。

## 页面返回与浏览状态

- 商城和购物车在本次应用会话内保留页面实例。返回商城时保留分类、分类栏横向位置、当前推荐商品和列表滚动位置。返回购物车或栈中的详情时保留该页的滚动位置。被覆盖的页面禁用触摸，并从无障碍树隐藏。
- 从商城或购物车打开详情后，页面返回和 Android 系统返回都回到原入口。从商城详情临时打开购物车时，系统返回回到原详情。从购物车打开的详情可直接回到已有购物车。主动切换底栏会回到所选底栏主页。
- 目录刷新时按 ID 保留分类和推荐商品。选中的分类被移除时回到「全部」，推荐商品被移除时选取最接近原位置的有效项。详情或试戴商品下架时，从返回栈移除该商品相关页面，并在前台商品受影响时提示用户。

### 精选画廊分页

- 轮播在 UI 线程把横向滚动偏移换算为连续页位置，RTL 布局按逻辑顺序换算。卡片和分页点共用这个值。正常动效下，分页点的宽度和颜色随拖动连续变化。关闭系统动画时跨过半页直接切换高亮，点按直接跳页。分页点的触区至少为 48×48 dp。空间不足时使用「上一款／下一款」与数字页码，数字跨过半页更新。
- 点按或拖动分页点、点按上一款或下一款统一调用 `scrollToPage(index)`。Android 按每页的绝对偏移 `snapToOffsets` 吸附，避免单页间距换算成物理像素后的误差累积。固定的卡片步长也用于列表布局，让列表重建时可以直接定位原款。
- 卡片落位后才确认当前商品，供读屏选中状态、页面返回和目录刷新使用。普通拖动以吸附结束确认。程序跳页以实际到达目标偏移确认。无拖动或惯性事件的原生滚动在短暂空闲后对齐并确认。轮播丢弃过期滚动回调，目录顺序变化后旧分页手势的回调也不再生效。[已知问题](environment-and-decisions.md#阶段-23-已知问题)

## 照片试戴流程

1. 用户从商品详情或购物车某件商品的「试戴」进入，再选择「照片试戴」或「实时预览」。两种模式均使用该商品的镜片，点击「加入购物车」才增加该商品数量。页面返回与 Android 系统返回都回到发起试戴的位置。照片模式的拍照界面打开时，系统返回先关闭相机。
2. 选图前提示使用双眼清晰的单人正脸照，照片只在本机处理。用户可从系统相册选图，或授权后用前摄拍照。出图后，点「换照片」可展开这两个入口。取消选图、关闭前摄或取消相机授权时，保留当前预览、查看模式与分隔线。页面按所选商品的 `lensId` 查找已校验的本机纹理，将照片 URI、纹理 URI 和纹理摘要传给 Kotlin。前摄启用镜像，Kotlin 在后台用 `ImageDecoder` 应用照片方向，将解码后照片的最长边限制在 1600 像素。定位和合成使用同一张校正图。
3. 页面显示「正在生成试戴效果」。MediaPipe Face Landmarker 在 CPU 上以 `IMAGE` 模式检测虹膜和眼睑。Kotlin 按虹膜位置、大小和方向拟合镜片纹理，再沿眼睑轮廓裁剪并做透明度融合。无脸、多人或双眼定位不可靠时提示换图。
4. Kotlin 返回结果 ID、校正原图与试戴预览的缓存 URI、图像尺寸和双眼边界。原图和试戴图均载入成功后才显示新结果。首次出图或成功换图时，分隔线从右端移至中点，露出右侧试戴效果，动画配置为 200 ms。系统关闭动画时直接显示中点。可裁切出双眼细节时，两层图像使用同一裁切范围，默认显示「双眼细节」。用户可点「查看全图」或「查看双眼细节」，切换时保留分隔比例。缺少有效裁切时只显示全图对比。
5. 照片和下方滑轨均支持点按和水平拖动。滑轨的可见行程按照片实际显示宽度计算，手柄中心和照片分隔线横向对齐。拖动时两者随手指移动，抬手停在对应位置。对比画布在默认和 RTL 布局中均从左侧计算裁切、手势和动画坐标，分隔线左侧是原图，右侧是试戴。到达端点时只显示对应图层和标签，手柄仍完整可见。滑轨触控区高 48 dp，在 Android 无障碍树中提供两侧比例。每次读屏增减操作调整 10 个百分点，并播报调整后的比例。
6. 同一纹理下换图时，已显示的预览保留查看模式和分隔线，并可继续对比。新结果失败时，画布旁显示原因及「重新选图」入口。目录更新纹理时隐藏过期预览。若换图在此过程中失败，应用尝试用新纹理重新渲染上一次成功的照片，并保留查看模式与比例。只有最新请求可以替换画面。失败或过期请求释放自己的临时结果，成功替换后释放旧结果。渲染与清理按顺序执行。结束试戴或离开试戴页时清理会话预览和应用生成的临时照片。「结束试戴」回到当前商品的选图界面。试戴日志只记录处理耗时与结果类型。

原生渲染、结果释放和临时输入删除在共享队列中依序执行。会话按引用跟踪应用缓存中的临时输入，同一文件被后续会话使用时保留到最后一个引用释放。系统相册的原始文件由系统管理。原生预览缓存首次使用时清理上一次进程遗留的预览。每个渲染器关闭时只清理各自的目录。

## 相册选图恢复

打开系统选图器前，`src/tryOnRecovery.ts` 将 `productId`、来源 `source`（`detail` 或 `cart`）和可选的 `returnPath` 写入 `Paths.cache/pending-try-on.json`。返回路径包含底栏和详情、购物车页面，可用于恢复多层返回。滚动位置和试戴预览属于当前界面会话。

Activity 在选图期间重建时，`IrisFit` 接收系统返回的结果，并在有待恢复结果时发送 `onPendingTryOnPhoto`。选图恢复模块在启动、回到前台或收到通知时排队读取结果，用本地目录快照核对商品与返回路径，消费一次标记，再把恢复后的路由交给应用入口。路径缺失或无效时，根据 `source` 回到发起试戴的详情或购物车。旧记录若只包含有效的 `productId` 和 `gray` 或 `brown` 纹理 ID，则恢复为从该商品详情发起的试戴，实际纹理以当前目录为准。

收到照片但记录缺失、损坏或商品已失效时，应用回到商城并提示重新选择商品。如果收到的 URI 指向应用缓存中的选图副本，应用会清理该副本。记录有效但恢复照片失败时，应用回到该商品的试戴页并提示重新选图。若用户在恢复完成前已主动切换页面，应用会放弃本次恢复并清理残留记录与待消费的选图结果。

## 实时预览

`TryOnScreen` 在同一商品下切换「照片试戴」和「实时预览」。切到实时后，已有照片预览、全图或双眼细节视图和分隔比例仍保留在试戴会话中。应用进程冷启动后，首次进入试戴默认使用照片模式。同一进程内重新进入试戴会沿用上次选择的模式。相册恢复收到照片时优先进入照片模式，选图或请求拍照权限期间暂缓切入实时。

### CameraX 双模式

| 模式 | 前摄与分析 | 画面合成 |
| --- | --- | --- |
| 贴合优先（`synced`，默认） | 只绑定 `ImageAnalysis`，首选 960×720。Face Landmarker 以 `VIDEO` 同步处理分析帧。 | `SyncedFrameCanvasView` 一起绘制该帧与对应的镜片位置。预览随分析结果更新。 |
| 流畅优先（`smooth`） | `Preview` 与 `ImageAnalysis` 共用 CameraX 视口，分析首选 640×480。Face Landmarker 以 `LIVE_STREAM` 异步处理。 | `PreviewView` 连续显示相机画面，独立画布叠加最近一次有效的跟踪结果。镜片位置的更新节奏随推理变化。 |

- 两种模式均用 `STRATEGY_KEEP_ONLY_LATEST` 保留最新分析帧，实际分析分辨率由设备协商。读取像素前校验 RGBA 格式、尺寸、步长和缓冲长度，丢弃 YUV 回退帧或截断帧。连续五帧无效时报告相机输入错误。收到下一张有效分析帧即可恢复，点「重试」也可重新绑定相机。
- 原生端按前摄镜像和旋转映射关键点，使用 One Euro 滤波平滑虹膜和眼睑的位置。实时检测配置为单脸，跟踪丢失或检测到眨眼时隐藏相应镜片。点「对比原眼」仅隐藏镜片叠层，画面和跟踪继续更新。分析帧和镜片合成都留在原生端，界面接收相机、推理和跟踪状态以及诊断信息。
- 渲染模式和推理偏好可分别切换，默认「贴合优先」与 GPU。应用将两项偏好原子写入 `Paths.document/irisfit-live-prefs.json`，冷启动时载入。

### 生命周期与重试

- 应用在前台、实时模式启用且相机权限有效时，CameraX 控制器在主线程绑定前摄。绑定成功后，跟踪器在串行执行器启动推理。退到后台或离开实时预览时，控制器解绑当前视图的用例并移除监听器，跟踪器关闭检测器，视图清空跟踪画面。绑定和检测器各自通过代次识别迟到回调。回到前台时应用刷新权限，满足条件后重新绑定。拒绝授权时可切回照片试戴。
- 相机故障时，切换 GPU／CPU 只保存推理偏好，界面保留故障提示和重试入口。点相机「重试」或切换渲染模式会重新绑定，用当前偏好启动推理。相机已绑定时，切换 GPU／CPU 或点推理「重试」只重建检测器。两个重试操作都复用当前原生视图。
- GPU 初始化或推理失败时尝试回退 CPU 一次。CPU 初始化或推理失败后进入失败状态，后续帧会关闭。手动重试、切换推理偏好或启动新会话时，才会再次初始化。

## 原生试戴接口

```ts
type EyeBounds = { left: number; top: number; right: number; bottom: number };

type TryOnPhotoPickerResult =
  | { canceled: true; assets: null }
  | { canceled: false; assets: [{ uri: string }] };

type LensTextureVerifyResult =
  | { valid: true; width: number; height: number; byteSize: number }
  | { valid: false; code: string };

type TryOnResult =
  | {
      status: 'ok';
      resultId: string;
      originalUri: string;
      previewUri: string;
      width: number;
      height: number;
      eyeBounds?: EyeBounds;
    }
  | { status: 'no-face' | 'eyes-not-usable' }
  | { status: 'error'; code: string };

interface IrisFitMethods {
  pickTryOnPhoto?(): Promise<TryOnPhotoPickerResult>;
  getPendingTryOnPhoto?(): Promise<TryOnPhotoPickerResult | null>;
  persistCatalogSnapshot(json: string): Promise<void>;
  persistLivePreferencesSnapshot(json: string): Promise<void>;
  verifyLensTexture(fileUri: string, expectedSha256: string): Promise<LensTextureVerifyResult>;
  renderTryOn(photoUri: string, textureUri: string, cacheKey: string): Promise<TryOnResult>;
  releaseTryOnResult(resultId: string): Promise<void>;
  clearTryOnSession(): Promise<void>;
}
```

`pickTryOnPhoto` 打开系统选图器，`getPendingTryOnPhoto` 读取并消费待恢复结果。代码保留对这两个选图方法的 `expo-image-picker` 回退。阶段 2.2b 的目录持久化和动态纹理接口需要使用包含新版 Kotlin 模块的 APK。

`verifyLensTexture` 将路径限制在应用私有纹理目录，核对文件大小为 1 字节至 512 KiB、PNG 头中宽高为 64 至 1024 像素、每通道 8 位 RGBA 与 SHA-256，并完整解码以拒绝损坏或部分可解的图像。`renderTryOn` 读取已校验的本机纹理，客户端以完整摘要作为 `cacheKey`。成功结果的宽高和 `eyeBounds` 均以校正图像的像素为单位，坐标原点在左上角。`eyeBounds` 是两个已验证眼睑区域的最小外接矩形。缺少有效裁切时只提供全图对比。

`releaseTryOnResult` 按 `resultId` 释放一次渲染结果。仍被其他结果引用的文件会保留。传入未知或已释放的 ID 时直接返回。`clearTryOnSession` 清理当前原生渲染器持有的预览和定位结果。阶段 5.2 起，界面会话逐结果释放其预览。

实时路径使用 `IrisFitLiveView`。视图接收启用状态 `active`、已校验的纹理 `textureUri` 和 `textureCacheKey`、镜片显隐 `showLens`、`renderMode` 和 `delegateMode`。界面递增 `cameraRetry` 请求重绑相机，或递增 `inferenceRetry` 请求在当前绑定上重建检测器。`persistLivePreferencesSnapshot` 将实时偏好写入独立于目录快照的应用私有文件。

每次 `onLiveStatusChange` 通过 `nativeEvent` 返回一份状态快照。阶段 5.1 的 JavaScript 和原生视图需要配套构建。 [TypeScript 接口](../modules/iris-fit/src/IrisFitModule.ts)

| 字段 | 含义 |
| --- | --- |
| `cameraState` | `idle`、`binding`、`bound`、`frame-error` 或 `failed`。 |
| `inferenceState` | `idle`、`starting`、`ready` 或 `failed`。 |
| `trackingState` | `idle`、`tracking`、`blink`、`no-face` 或 `multi-face`。现有单脸检测配置下，界面不会收到多人识别结果。 |
| `cameraError` | 可选，`camera-permission-denied`、`camera-bind-failed` 或 `camera-frame-invalid`。 |
| `inferenceError` | 可选，`model-unavailable` 或 `detection-failed`。 |
| `actualDelegate` | 检测器就绪时为实际使用的 `gpu` 或 `cpu`。 |
| `inferenceMs`、`fps` | 启用 `debugStatsEnabled` 时可报告推理耗时（毫秒）和跟踪更新频率（Hz）。 |

## 测试与验收

- 阶段 1 在 Android 16 真机验证了离线出图、相册、前摄、拖动对比、EXIF 旋转、镜像、识别失败、拒绝相机权限和临时文件清理。[阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3)
- 阶段 2 验证了商城筛选、详情和试戴页加购，以及购物车重启后的持久化。阶段 2.1 验证了按商品试戴、退出时返回来源、全图与双眼细节、相册选图恢复及快速退出后重新试戴。[阶段 2.1 实测记录](environment-and-decisions.md#阶段-21-实测结果)
- 阶段 2.2b 验证了云端同步与离线缓存、纹理故障回退、下架购物车记录、页面返回位置及 Activity 重建后的多层返回。[阶段 2.2b 实测记录](environment-and-decisions.md#阶段-22b-实测结果)
- 阶段 2.3 分轮验证了首次出图、滑轨对齐、两端与全图切换、失败后保留预览、加购上限、大字号、关闭动画及 TalkBack 调节比例。合并前还回归了分页落位、原生无障碍滚动和 RTL 下的画廊与试戴对比。[阶段 2.3 实测记录](environment-and-decisions.md#阶段-23-实测结果)
- 阶段 4 在 Android 16 的独立 Release APK 上验证了前摄双模式、GPU／CPU 切换、前后台与权限恢复、偏好保存，以及来回切换后保留照片对比状态。[阶段 4 实测记录](environment-and-decisions.md#阶段-4-实测结果)
- 阶段 5.1 用 Kotlin 测试、Debug 真机故障注入和独立 Release APK 回归验证了相机与推理分别重试以及生命周期恢复。[阶段 5.1 实测记录](environment-and-decisions.md#阶段-51-实测结果)
- 阶段 5.2–5.5 验证了照片会话资源归属、选图恢复、目录事务和覆盖安装兼容，并将模块依赖规则纳入自动化回归。[阶段 5.5 集成验收](environment-and-decisions.md#阶段-55-集成验收)
