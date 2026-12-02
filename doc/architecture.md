# 系统架构

Iris Fit Android 从静态站点同步美瞳商城目录，在手机上完成照片试戴、前摄实时预览和购物车持久化。本文描述目录与导航、两种试戴流程及其原生接口。

## 模块与数据归属

| 模块 | 职责 |
| --- | --- |
| React Native 界面与路由 | `App.tsx` 管理商城和购物车底栏及详情、试戴页面。`src/navigation.ts` 维护返回栈，并校验选图恢复时保存的返回路径。 |
| 商品目录与纹理 | `src/catalog/` 拉取并校验目录，管理目录快照与镜片纹理缓存。商品通过 `lensId` 关联纹理，商城根据目录生成分类和推荐。 |
| 购物车 | `src/cart/` 保存商品 ID 和数量，通过临时文件写入后覆盖 `Paths.document/irisfit-cart.json`。在售商品按当前目录的整数分价格计算小计和合计，购物车为本机模拟流程。 |
| 照片入口 | `IrisFit` 原生模块打开 Android 系统选图器并接收单张照片，代码保留 `expo-image-picker` 回退。前摄拍照由 `expo-camera` 提供，两种入口都返回本机 URI。 |
| Android 试戴模块 | 本地 Expo Kotlin 模块负责目录快照的原子替换、镜片纹理校验、照片解码与校正、调用随包的 MediaPipe Face Landmarker、合成镜片和管理临时预览文件。 |
| 前摄实时预览 | `LiveTryOnStage` 管理权限、实时设置和原眼对比。`IrisFitLiveTryOnView` 绑定 CameraX 前摄并绘制镜片，`LiveEyeTracker` 在原生侧调用 MediaPipe 处理帧。 |

## 云端目录与本地缓存

- GitHub Pages 发布 `schemaVersion: 1` 的静态 JSON，包含目录版本、商品、分类、首页推荐顺序和纹理地址与摘要。客户端校验商品及分类引用、整数分金额以及纹理 URL 和 SHA-256。金额校验确保按各商品的最大加购数量合计后仍可逐分准确显示。[云端目录](https://iris-fit.dowdah.com/v1/catalog.json)
- 应用冷启动先读取并校验本地目录，再请求云端。商城可下拉或点同步状态重试。快照有 ETag 时，请求携带 `If-None-Match`。收到 HTTP 304 后继续使用快照，并检查和补下载缺失纹理。快照保存目录、ETag 和抓取时间，由 Kotlin 通过同目录临时文件同步写入后原子替换 `Paths.document/irisfit-catalog.json`。
- 首次取到有效目录时先保存并展示商品，再下载缺失纹理。已有目录时，候选目录引用的纹理全部就绪后才换入新版本。请求、校验或写入失败时保留已有快照及可用纹理。无有效缓存时，商城显示空态并提供联网重试。商品目录与镜片 PNG 由云端提供，识别模型随应用打包。
- 纹理存放在 `Paths.document/irisfit-lenses/`，新缓存以完整摘要命名为 `<sha256>.png`，仍可读取通过验证的早期开发缓存 `<lensId>-<hash8>.png`。下载过程限制字节数，写入临时文件并校验后移入缓存。同一摘要复用进行中的下载。目录同步后会尝试清理未被当前目录引用的旧文件，在途下载受保护。纹理缺失时，可在试戴页重新下载。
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

## 相册选图恢复

打开系统选图器前，`src/tryOnRecovery.ts` 将 `productId`、来源 `source`（`detail` 或 `cart`）和可选的 `returnPath` 写入 `Paths.cache/pending-try-on.json`。返回路径包含底栏和详情、购物车页面，可用于恢复多层返回。滚动位置和试戴预览属于当前界面会话。

Activity 在选图期间重建时，`IrisFit` 接收系统返回的结果，并在有待恢复结果时发送 `onPendingTryOnPhoto`。页面在启动、回到前台或收到通知时读取结果，使用本地目录快照核对商品与返回路径，随后消费标记。路径缺失或无效时，根据 `source` 回到发起试戴的详情或购物车。旧记录若只包含有效的 `productId` 和 `gray` 或 `brown` 纹理 ID，则恢复为从该商品详情发起的试戴，实际纹理以当前目录为准。

收到照片但记录缺失、损坏或商品已失效时，应用回到商城并提示重新选择商品。如果收到的 URI 指向应用缓存中的选图副本，应用会清理该副本。记录有效但恢复照片失败时，应用回到该商品的试戴页并提示重新选图。若用户在恢复完成前已主动切换页面，应用会放弃本次恢复并清理残留记录与待消费的选图结果。

## 实时预览

`TryOnScreen` 在同一商品下切换「照片试戴」和「实时预览」。切到实时后，已有照片预览、全图或双眼细节视图和分隔比例仍保留在试戴会话中。应用进程冷启动后，首次进入试戴默认使用照片模式。同一进程内重新进入试戴会沿用上次选择的模式。相册恢复收到照片时优先进入照片模式，选图或请求拍照权限期间暂缓切入实时。

### CameraX 双模式

| 模式 | 前摄与分析 | 画面合成 |
| --- | --- | --- |
| 贴合优先（`synced`，默认） | 只绑定 `ImageAnalysis`，首选 960×720。Face Landmarker 以 `VIDEO` 同步处理分析帧。 | `SyncedFrameCanvasView` 一起绘制该帧与对应的镜片位置。预览随分析结果更新。 |
| 流畅优先（`smooth`） | `Preview` 与 `ImageAnalysis` 共用 CameraX 视口，分析首选 640×480。Face Landmarker 以 `LIVE_STREAM` 异步处理。 | `PreviewView` 连续显示相机画面，独立画布叠加最近一次有效的跟踪结果。镜片位置的更新节奏随推理变化。 |

- 两种模式均用 `STRATEGY_KEEP_ONLY_LATEST` 保留最新分析帧，实际分析分辨率由设备协商。读取像素前校验 RGBA 格式、尺寸、步长和缓冲长度，丢弃 YUV 回退帧或截断帧，连续无效时报告错误。
- 原生端按前摄镜像和旋转映射关键点，使用 One Euro 滤波平滑虹膜和眼睑的位置。实时检测配置为单脸，跟踪丢失或检测到眨眼时隐藏相应镜片。点「对比原眼」仅隐藏镜片叠层，画面和跟踪继续更新。分析帧和镜片合成都留在原生端，界面只接收跟踪状态和诊断信息。
- 渲染模式和推理偏好可分别切换，默认「贴合优先」与 GPU。GPU 初始化或推理失败时自动回退 CPU。应用将两项偏好原子写入 `Paths.document/irisfit-live-prefs.json`，冷启动时载入。
- 原生视图在应用前台、实时模式启用且相机权限有效时启动。应用转到后台或离开实时后解绑相机用例并清空画面。回到前台时刷新权限并在满足条件时重绑。拒绝授权时可切回照片试戴。严重相机错误进入重试提示，重试会重新创建原生视图。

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

`releaseTryOnResult` 按 `resultId` 释放一次渲染结果。仍被其他结果引用的文件会保留。传入未知或已释放的 ID 时直接返回。`clearTryOnSession` 清理本次试戴会话的全部预览文件和原生定位结果。阶段 2.3 的逐结果释放需要使用包含该接口的 APK。

实时路径使用 `IrisFitLiveView`。视图接收启用状态 `active`、已校验的纹理 URI 和摘要、镜片显隐 `showLens`、`renderMode` 和 `delegateMode`。`onLiveStatusChange` 回报跟踪状态、错误码或实际推理委托，开发版可附带推理耗时与跟踪更新频率。`persistLivePreferencesSnapshot` 将实时偏好写入独立于目录快照的应用私有文件。

## 测试与验收

- 阶段 1 在 Android 16 真机验证了离线出图、相册、前摄、拖动对比、EXIF 旋转、镜像、识别失败、拒绝相机权限和临时文件清理。[阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3)
- 阶段 2 验证了商城筛选、详情和试戴页加购，以及购物车重启后的持久化。阶段 2.1 验证了按商品试戴、退出时返回来源、全图与双眼细节、相册选图恢复及快速退出后重新试戴。[阶段 2.1 实测记录](environment-and-decisions.md#阶段-21-实测结果)
- 阶段 2.2b 验证了云端同步与离线缓存、纹理故障回退、下架购物车记录、页面返回位置及 Activity 重建后的多层返回。[阶段 2.2b 实测记录](environment-and-decisions.md#阶段-22b-实测结果)
- 阶段 2.3 分轮验证了首次出图、滑轨对齐、两端与全图切换、失败后保留预览、加购上限、大字号、关闭动画及 TalkBack 调节比例。合并前还回归了分页落位、原生无障碍滚动和 RTL 下的画廊与试戴对比。[阶段 2.3 实测记录](environment-and-decisions.md#阶段-23-实测结果)
- 阶段 4 在 Android 16 的独立 Release APK 上验证了前摄双模式、GPU／CPU 切换、前后台与权限恢复、偏好保存，以及来回切换后保留照片对比状态。[阶段 4 实测记录](environment-and-decisions.md#阶段-4-实测结果)
