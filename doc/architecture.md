# 系统架构

Iris Fit Android 在手机本地提供美瞳商城浏览、静态人像试戴合成和本地持久化购物车。本文描述当前已落地的界面模块、商品与持久化边界以及原生试戴接口。

## 模块与数据归属

| 模块 | 职责 |
| --- | --- |
| React Native 界面与路由 | `App.tsx` 管理商城和购物车两个底栏入口，以及商品详情和独立试戴页。试戴路由由 `productId` 和入口来源组成，来源为商品详情（`detail`）或购物车（`cart`）。`src/tryOnRecovery.ts` 在打开相册前将这两个字段写入应用缓存。 |
| 商品与购物车 | `src/data/catalog.ts` 内置 4 款随包商品、预设首页推荐与 4 个分类，商品通过 `lensId` 关联随包的 `gray` / `brown` 纹理；`src/cart/` 仅持久化 `{ productId, quantity }`（经 `expo-file-system` 原子写入 `Paths.document/irisfit-cart.json`），以目录整数分价格计算小计与合计，不接支付。 |
| 照片入口 | `IrisFit` 原生模块打开 Android 系统选图器并接收单张照片。旧调试 APK 使用 `expo-image-picker` 兼容路径。前摄由 `expo-camera` 提供，两种入口都返回本机 URI。 |
| Android 试戴模块 | 本地 Expo Kotlin 模块。负责解码和校正照片，调用随包的 MediaPipe Face Landmarker，合成镜片并管理临时预览文件。 |

## 照片试戴流程

1. 用户从商品详情或购物车某件商品的「照片试戴」进入。试戴页展示并预览这一件商品，点击「加入购物车」才增加该商品数量。页面返回与 Android 系统返回都回到发起试戴的位置。前摄开启时，系统返回先关闭相机。
2. 用户可从系统相册选图，或授权后用前摄拍照。取消时保留当前预览。页面根据 `productId` 从商品目录读取 `lensId`，再将本机照片 URI 和 `lensId` 传给 Kotlin。前摄启用镜像，Kotlin 在后台用 `ImageDecoder` 应用照片方向，将解码后照片的最长边限制在 1600 像素。定位和合成使用同一张校正图。相机权限被拒绝或图片不可读取时，页面提示用户如何继续。
3. MediaPipe Face Landmarker 在 CPU 上以 `IMAGE` 模式检测虹膜和眼睑。Kotlin 按虹膜位置、大小和方向拟合镜片纹理，再沿眼睑轮廓裁剪并做透明度融合。无脸、多人或双眼定位不可靠时提示换图。
4. Kotlin 返回校正后的原图与试戴预览的缓存 URI、图像尺寸和双眼边界。两张图默认完整显示，在同一画布内对齐；分隔线左侧显示原图，右侧显示试戴。向左拖动可看更多试戴效果，向右拖动可看更多原图。快速拨动时，分隔线沿手势方向惯性滑动，移动范围限制在图像内。
5. 有效的双眼边界可用于「双眼细节」。界面对两层应用相同的裁切范围，不重新推理，也不生成额外图片。点「返回全图」可退出细节视图，切换查看范围时保留分隔线比例。换入另一张照片或结束试戴后恢复默认全图。
6. 渲染和清理依次执行，快速换图时只显示最新请求的结果。换图、结束试戴或离开试戴页时，清理应用生成的导入副本、临时拍照文件和试戴预览。「结束试戴」回到当前商品的选图界面。试戴日志只记录处理耗时与结果类型。

## 相册选图恢复

Activity 在选图期间重建时，`IrisFit` 接收系统返回的结果，并在有待恢复结果时发送 `onPendingTryOnPhoto`。页面在启动、回到前台或收到该通知时读取结果。有效的缓存记录会恢复原商品和返回来源。旧记录若包含目录中有效的 `productId` 及灰或棕纹理 ID，返回目标设为该商品详情，渲染仍以当前商品目录为准。

收到照片但记录缺失、损坏或商品已失效时，应用回到商城并提示重新选择商品。如果收到的 URI 指向应用缓存中的选图副本，应用会清理该副本。记录有效但恢复照片失败时，应用回到该商品的试戴页并提示重新选图。

## 原生试戴接口

```ts
type EyeBounds = { left: number; top: number; right: number; bottom: number };

type TryOnPhotoPickerResult =
  | { canceled: true; assets: null }
  | { canceled: false; assets: [{ uri: string }] };

type TryOnResult =
  | {
      status: 'ok';
      originalUri: string;
      previewUri: string;
      width: number;
      height: number;
      eyeBounds?: EyeBounds;
    }
  | { status: 'no-face' | 'eyes-not-usable' }
  | { status: 'error'; code: string };

pickTryOnPhoto(): Promise<TryOnPhotoPickerResult>;
getPendingTryOnPhoto(): Promise<TryOnPhotoPickerResult | null>;
renderTryOn(photoUri: string, lensId: string): Promise<TryOnResult>;
clearTryOnSession(): Promise<void>;
```

`pickTryOnPhoto` 打开系统选图器，`getPendingTryOnPhoto` 读取并消费待恢复结果。旧调试 APK 缺少这两个方法时，应用使用 `expo-image-picker`。`renderTryOn` 接收本机照片 URI 和商品映射的纹理 ID。成功结果的宽高和 `eyeBounds` 均以校正图像的像素为单位，坐标原点在左上角。`eyeBounds` 是两个已验证眼睑区域的最小外接矩形。旧调试 APK 缺少该字段，或界面无法据此生成有效裁切时，只提供全图对比。`clearTryOnSession` 释放原生模块中的定位结果和预览文件。

## 测试与实时扩展

- 阶段 1 在 Android 16 真机验证了离线出图、相册、前摄、拖动对比、EXIF 旋转、镜像、识别失败、拒绝相机权限和临时文件清理。[阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3)
- 阶段 2 验证了商城筛选、详情和试戴页加购，以及购物车重启后的持久化。阶段 2.1 验证了按商品试戴、退出时返回来源、全图与双眼细节、相册选图恢复及快速退出后重新试戴。[阶段 2.1 实测记录](environment-and-decisions.md#阶段-21-实测结果)
- 实时预览不在首版范围。若后续支持，由原生侧用 CameraX 和 MediaPipe `LIVE_STREAM` 处理帧并渲染，记录延迟、更新频率、眨眼和丢脸表现；不对未经真机测量的帧率作承诺。
