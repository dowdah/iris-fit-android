# 系统架构

Iris Fit Android 从静态站点同步美瞳商城目录，在手机上完成照片试戴和购物车持久化。本文描述目录更新、页面返回、选图恢复和原生试戴接口。

## 模块与数据归属

| 模块 | 职责 |
| --- | --- |
| React Native 界面与路由 | `App.tsx` 管理商城和购物车底栏及详情、试戴页面。`src/navigation.ts` 维护返回栈，并校验选图恢复时保存的返回路径。 |
| 商品目录与纹理 | `src/catalog/` 拉取并校验目录，管理目录快照与镜片纹理缓存。商品通过 `lensId` 关联纹理，商城根据目录生成分类和推荐。 |
| 购物车 | `src/cart/` 保存商品 ID 和数量，通过临时文件写入后覆盖 `Paths.document/irisfit-cart.json`。在售商品按当前目录的整数分价格计算小计和合计，购物车为本机模拟流程。 |
| 照片入口 | `IrisFit` 原生模块打开 Android 系统选图器并接收单张照片，代码保留 `expo-image-picker` 回退。前摄由 `expo-camera` 提供，两种入口都返回本机 URI。 |
| Android 试戴模块 | 本地 Expo Kotlin 模块负责目录快照的原子替换、镜片纹理校验、照片解码与校正、调用随包的 MediaPipe Face Landmarker、合成镜片和管理临时预览文件。 |

## 云端目录与本地缓存

- GitHub Pages 发布 `schemaVersion: 1` 的静态 JSON，包含目录版本、商品、分类、首页推荐顺序和纹理地址与摘要。客户端校验商品及分类引用、整数分金额以及纹理 URL 和 SHA-256。金额校验确保按各商品的最大加购数量合计后仍可逐分准确显示。[云端目录](https://iris-fit.dowdah.com/v1/catalog.json)
- 应用冷启动先读取并校验本地目录，再请求云端。商城可下拉或点同步状态重试。快照有 ETag 时，请求携带 `If-None-Match`。收到 HTTP 304 后继续使用快照，并检查和补下载缺失纹理。快照保存目录、ETag 和抓取时间，由 Kotlin 通过同目录临时文件同步写入后原子替换 `Paths.document/irisfit-catalog.json`。
- 首次取到有效目录时先保存并展示商品，再下载缺失纹理。已有目录时，候选目录引用的纹理全部就绪后才换入新版本。请求、校验或写入失败时保留已有快照及可用纹理。无有效缓存时，商城显示空态并提供联网重试。商品目录与镜片 PNG 由云端提供，识别模型随应用打包。
- 纹理存放在 `Paths.document/irisfit-lenses/`，新缓存以完整摘要命名为 `<sha256>.png`，仍可读取通过验证的早期开发缓存 `<lensId>-<hash8>.png`。下载过程限制字节数，写入临时文件并校验后移入缓存。同一摘要复用进行中的下载。目录同步后会尝试清理未被当前目录引用的旧文件，在途下载受保护。纹理缺失时，可在试戴页重新下载。
- 购物车和目录分别持久化。目录暂不可用时保留加购记录，等待同步。有效目录中找不到的商品显示为「已下架」，保留原数量并支持移除，合计只包含在售商品。购物车和目录读取完成后才允许加购。购物车用最新数量判断每次加购，同款最多 99 件。成功时更新数量、给出一次触觉和一条读屏公告，并提供「去购物车」入口。达到上限时禁用加购和增加数量的操作，显示「已达 99 件」。

## 页面返回与浏览状态

- 商城和购物车在本次应用会话内保留页面实例。返回商城时保留分类、分类栏横向位置、当前推荐商品和列表滚动位置。返回购物车或栈中的详情时保留该页的滚动位置。被覆盖的页面禁用触摸，并从无障碍树隐藏。
- 从商城或购物车打开详情后，页面返回和 Android 系统返回都回到原入口。从商城详情临时打开购物车时，系统返回回到原详情。从购物车打开的详情可直接回到已有购物车。主动切换底栏会回到所选底栏主页。
- 目录刷新时按 ID 保留分类和推荐商品。选中的分类被移除时回到「全部」，推荐商品被移除时选取最接近原位置的有效项。详情或试戴商品下架时，从返回栈移除该商品相关页面，并在前台商品受影响时提示用户。

## 照片试戴流程

1. 用户从商品详情或购物车某件商品的「照片试戴」进入。试戴页展示并预览这一件商品，点击「加入购物车」才增加该商品数量。页面返回与 Android 系统返回都回到发起试戴的位置。前摄开启时，系统返回先关闭相机。
2. 选图前提示使用双眼清晰的单人正脸照，照片只在本机处理。用户可从系统相册选图，或授权后用前摄拍照。出图后，点「换照片」可展开这两个入口。取消选图、关闭前摄或取消相机授权时，保留当前预览、查看模式与分隔线。页面按所选商品的 `lensId` 查找已校验的本机纹理，将照片 URI、纹理 URI 和纹理摘要传给 Kotlin。前摄启用镜像，Kotlin 在后台用 `ImageDecoder` 应用照片方向，将解码后照片的最长边限制在 1600 像素。定位和合成使用同一张校正图。
3. 页面显示「正在生成试戴效果」。MediaPipe Face Landmarker 在 CPU 上以 `IMAGE` 模式检测虹膜和眼睑。Kotlin 按虹膜位置、大小和方向拟合镜片纹理，再沿眼睑轮廓裁剪并做透明度融合。无脸、多人或双眼定位不可靠时提示换图。
4. Kotlin 返回结果 ID、校正原图与试戴预览的缓存 URI、图像尺寸和双眼边界。原图和试戴图均载入成功后才显示新结果。首次出图或成功换图时，分隔线从右端移至中点，露出右侧试戴效果，动画配置为 200 ms。系统关闭动画时直接显示中点。可裁切出双眼细节时，两层图像使用同一裁切范围，默认显示「双眼细节」。用户可点「查看全图」或「查看双眼细节」，切换时保留分隔比例。缺少有效裁切时只显示全图对比。
5. 照片和下方滑轨均支持点按和水平拖动。滑轨的可见行程按照片实际显示宽度计算，手柄中心和照片分隔线横向对齐。拖动时两者随手指移动，抬手停在对应位置。分隔线左侧是原图，右侧是试戴。到达端点时只显示对应图层和标签，手柄仍完整可见。滑轨触控区高 48 dp，在 Android 无障碍树中提供两侧比例。每次读屏增减操作调整 10 个百分点，并播报调整后的比例。
6. 换图期间，已显示的预览保留查看模式和分隔线，并可继续对比。新结果失败时，画布旁显示原因及「重新选图」入口。只有最新请求可以替换画面。失败或过期请求释放自己的临时结果，成功替换后释放旧结果。渲染与清理按顺序执行。结束试戴或离开试戴页时清理会话预览和应用生成的临时照片。「结束试戴」回到当前商品的选图界面。试戴日志只记录处理耗时与结果类型。

## 相册选图恢复

打开系统选图器前，`src/tryOnRecovery.ts` 将 `productId`、来源 `source`（`detail` 或 `cart`）和可选的 `returnPath` 写入 `Paths.cache/pending-try-on.json`。返回路径包含底栏和详情、购物车页面，可用于恢复多层返回。滚动位置和试戴预览属于当前界面会话。

Activity 在选图期间重建时，`IrisFit` 接收系统返回的结果，并在有待恢复结果时发送 `onPendingTryOnPhoto`。页面在启动、回到前台或收到通知时读取结果，使用本地目录快照核对商品与返回路径，随后消费标记。路径缺失或无效时，根据 `source` 回到发起试戴的详情或购物车。旧记录若只包含有效的 `productId` 和 `gray` 或 `brown` 纹理 ID，则恢复为从该商品详情发起的试戴，实际纹理以当前目录为准。

收到照片但记录缺失、损坏或商品已失效时，应用回到商城并提示重新选择商品。如果收到的 URI 指向应用缓存中的选图副本，应用会清理该副本。记录有效但恢复照片失败时，应用回到该商品的试戴页并提示重新选图。若用户在恢复完成前已主动切换页面，应用会放弃本次恢复并清理残留记录与待消费的选图结果。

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
  verifyLensTexture(fileUri: string, expectedSha256: string): Promise<LensTextureVerifyResult>;
  renderTryOn(photoUri: string, textureUri: string, cacheKey: string): Promise<TryOnResult>;
  releaseTryOnResult(resultId: string): Promise<void>;
  clearTryOnSession(): Promise<void>;
}
```

`pickTryOnPhoto` 打开系统选图器，`getPendingTryOnPhoto` 读取并消费待恢复结果。代码保留对这两个选图方法的 `expo-image-picker` 回退。阶段 2.2b 的目录持久化和动态纹理接口需要使用包含新版 Kotlin 模块的 APK。

`verifyLensTexture` 将路径限制在应用私有纹理目录，核对文件大小为 1 字节至 512 KiB、PNG 头中宽高为 64 至 1024 像素、每通道 8 位 RGBA 与 SHA-256，并完整解码以拒绝损坏或部分可解的图像。`renderTryOn` 读取已校验的本机纹理，客户端以完整摘要作为 `cacheKey`。成功结果的宽高和 `eyeBounds` 均以校正图像的像素为单位，坐标原点在左上角。`eyeBounds` 是两个已验证眼睑区域的最小外接矩形。缺少有效裁切时只提供全图对比。

`releaseTryOnResult` 按 `resultId` 释放一次渲染结果。仍被其他结果引用的文件会保留。传入未知或已释放的 ID 时直接返回。`clearTryOnSession` 清理本次试戴会话的全部预览文件和原生定位结果。阶段 2.3 的逐结果释放需要使用包含该接口的 APK。

## 测试与实时扩展

- 阶段 1 在 Android 16 真机验证了离线出图、相册、前摄、拖动对比、EXIF 旋转、镜像、识别失败、拒绝相机权限和临时文件清理。[阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3)
- 阶段 2 验证了商城筛选、详情和试戴页加购，以及购物车重启后的持久化。阶段 2.1 验证了按商品试戴、退出时返回来源、全图与双眼细节、相册选图恢复及快速退出后重新试戴。[阶段 2.1 实测记录](environment-and-decisions.md#阶段-21-实测结果)
- 阶段 2.2b 验证了云端同步与离线缓存、纹理故障回退、下架购物车记录、页面返回位置及 Activity 重建后的多层返回。[阶段 2.2b 实测记录](environment-and-decisions.md#阶段-22b-实测结果)
- 阶段 2.3 验证了首次出图、滑轨对齐、两端与全图切换、失败后保留预览、加购上限，以及大字号、关闭动画和 TalkBack 调节比例。[阶段 2.3 实测记录](environment-and-decisions.md#阶段-23-实测结果)
- 实时预览不在首版范围。若后续支持，由原生侧用 CameraX 和 MediaPipe `LIVE_STREAM` 处理帧并渲染，记录延迟、更新频率、眨眼和丢脸表现；不对未经真机测量的帧率作承诺。
