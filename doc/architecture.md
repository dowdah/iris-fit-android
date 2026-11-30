# 系统架构

Iris Fit Android 在手机本地提供美瞳商城浏览、静态人像试戴合成和本地持久化购物车。本文描述当前已落地的界面模块、商品与持久化边界以及原生试戴接口。

## 模块与数据归属

| 模块 | 职责 |
| --- | --- |
| React Native 界面与路由 | `App.tsx` 管理轻量状态导航（商城首页、商品详情、照片试戴、购物车底栏及 `BackHandler` 返回栈），协调 `ShopHomeScreen`、`ProductDetailScreen`、`TryOnScreen` 与 `CartScreen`；`src/tryOnRecovery.ts` 配合 `ImagePicker.getPendingResultAsync()` 在 Android 重建 Activity 后恢复待处理的相册选图及当前 `productId` / `lensId`。 |
| 商品与购物车 | `src/data/catalog.ts` 内置 4 款随包商品、预设首页推荐与 4 个分类，商品通过 `lensId` 关联随包的 `gray` / `brown` 纹理；`src/cart/` 仅持久化 `{ productId, quantity }`（经 `expo-file-system` 原子写入 `Paths.document/irisfit-cart.json`），以目录整数分价格计算小计与合计，不接支付。 |
| 照片入口 | `expo-image-picker` 打开系统相册选取单张图，`expo-camera` 调用前摄拍照。两种入口都返回本机 URI。 |
| Android 试戴模块 | 本地 Expo Kotlin 模块。负责解码和校正照片，调用随包的 MediaPipe Face Landmarker，合成镜片并管理临时预览文件。 |

## 照片试戴流程

1. 用户可以从系统相册选图，也可以授权后用前摄拍照。取消选图或拍照时保留当前结果。Android 重建 Activity 后，页面会尝试恢复待处理的相册选择。相机权限被拒绝或图片不可读取时，页面提示用户如何继续。
2. 页面将本机 URI 和款式 ID 传给 Kotlin。前摄入口启用镜像，Kotlin 在后台用 `ImageDecoder` 应用照片方向，并将解码后照片的最长边限制在 1600 像素。定位和合成使用同一张校正图。
3. MediaPipe Face Landmarker 在 CPU 上以 `IMAGE` 模式检测虹膜和眼睑。Kotlin 按虹膜位置、大小和方向拟合镜片纹理，再沿眼睑轮廓裁剪并做透明度融合。无脸、多人或双眼定位不可靠时提示换图。
4. Kotlin 返回校正后的原图与试戴预览的缓存 URI、图像尺寸和双眼边界。两张图默认完整显示，在同一画布内对齐；分隔线左侧显示原图，右侧显示试戴。向左拖动可看更多试戴效果，向右拖动可看更多原图。快速拨动时，分隔线沿手势方向惯性滑动，移动范围限制在图像内。
5. 有效的双眼边界可用于「双眼细节」。界面对两层应用相同的裁切范围，不重新推理，也不生成额外图片。点「返回全图」可退出细节视图；切换查看范围或在同一张照片上切款时保留分隔线比例。换入另一张照片或结束试戴后恢复默认全图。
6. 同一会话内切款复用校正图和双眼定位结果，快速换图或切款时只呈现最新请求的结果。换图及结束试戴时，清理范围限于应用生成的导入副本、临时拍照文件和试戴预览。试戴日志只记录处理耗时与结果类型。

## 原生试戴接口

```ts
type EyeBounds = { left: number; top: number; right: number; bottom: number };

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

renderTryOn(photoUri: string, lensId: string): Promise<TryOnResult>;
clearTryOnSession(): Promise<void>;
```

`renderTryOn` 用本机 URI 引用照片，接收内置款式 ID。成功结果的宽高和 `eyeBounds` 均以校正图像的像素为单位，坐标原点在左上角。`eyeBounds` 是两个已验证眼睑区域的最小外接矩形，不包含完整关键点；旧调试 APK 缺少该字段，或界面无法据此生成有效裁切时，只提供全图对比。`clearTryOnSession` 释放原生模块中的定位结果和预览文件。

## 测试与实时扩展

- Android 16 真机已验证固定样张离线出图、系统相册选图、前摄拍照、拖动对比和两款镜片切换。同一张相册图来回切款时，日志记录一次推理。
- 已复测 EXIF 旋转、镜像、无脸、严重遮挡、拒绝相机权限、取消、快速换图、结束试戴清理，以及选图时 Activity 重建后的恢复。 [阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3)
- 阶段 2 在同一 Android 16 真机验证了首页预设推荐与四分类筛选、从棕色商品详情携 `lensId` 进入试戴并首次直接渲染棕色样张、试戴页切款同步更新关联商品与单次推理复用、详情与试戴页加购、购物车数量调整与移除，以及 `am force-stop` 强杀冷启动后购物车商品与清空状态的持久化保留。
- 实时预览不在首版范围。若后续支持，由原生侧用 CameraX 和 MediaPipe `LIVE_STREAM` 处理帧并渲染，记录延迟、更新频率、眨眼和丢脸表现；不对未经真机测量的帧率作承诺。
