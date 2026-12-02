# Iris Fit Android

基于端侧人脸关键点检测的 Android 美瞳商城，支持照片 AR 试戴和前摄实时预览。试戴仅用于预览镜片外观。

## 功能范围

从商品详情或购物车中单件商品的「试戴」进入，可在「照片试戴」和「实时预览」之间切换。

| 功能 | 交付内容 |
| --- | --- |
| 商城 | 从云端目录同步商品、分类、人工配置的首页推荐和镜片纹理。首次同步成功后可浏览本机缓存。无缓存时，商城提供联网重试入口。 |
| 照片试戴 | 从系统相册选图或用前摄拍照。应用在端侧定位虹膜和眼睑，按所选商品渲染镜片。可裁切出双眼细节时优先显示近景，并提供全图切换。在照片上或下方滑轨点按、拖动，可对比原图和试戴效果。换图失败时保留上一次成功的预览，可重新选图。 |
| 实时预览 | 授予相机权限后，通过前摄实时叠加所选镜片。可选「贴合优先」或「流畅优先」，并切换 GPU 或 CPU 推理。点「对比原眼」可暂时隐藏镜片。 |
| 购物车 | 可添加、移除、调整数量和查看合计。同款最多 99 件。达到上限时，详情和试戴页的加购按钮显示「已达 99 件」。购物车禁用该款的「+」，并提供上限读屏提示。加购记录在重启后保留，下架商品可单独移除。购物车为本机模拟流程。 |

商品目录和镜片纹理由 GitHub Pages 提供。照片和前摄画面均在本机处理，临时照片预览随试戴会话清理。

## 项目状态

应用最低安装版本为 **Android 9（API 28）**。阶段 1 的照片试戴与阶段 2 的商城、试戴联动和本地购物车均通过了 Android 16 真机核心流程验收。[阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3) · [阶段 2 实测记录](doc/environment-and-decisions.md#阶段-2-实测结果)

阶段 2.1 已合入主分支，更新了商城、详情和购物车界面，并将照片试戴绑定到所选商品、退出试戴时回到原入口。Android 16 真机已验证两条入口、同色商品各自的价格和加购归属、全图与双眼细节对比，以及选图期间 Activity 重建后的恢复。[阶段 2.1 实测记录](doc/environment-and-decisions.md#阶段-21-实测结果) · [PR #5](https://github.com/dowdah/iris-fit-android/pull/5)

阶段 2.2b 已合入主分支。Android 16 真机验证了云端同步、缓存回退、缺失纹理重试和下架商品处理。返回商城、购物车和详情时保留本次浏览位置，系统选图期间 Activity 重建后可恢复商品与多层返回路径。[阶段 2.2b 实测记录](doc/environment-and-decisions.md#阶段-22b-实测结果) · [PR #6](https://github.com/dowdah/iris-fit-android/pull/6)

阶段 2.3 已合入 `main`（`a0c6892`）。精选画廊的分页指示随卡片移动，卡片落位后确认当前款。Android 16 真机分轮验证了分页落位、试戴对比、换图失败回退、快速加购至 99 件及 TalkBack 反馈。实测记录按提交列出验证范围，并记录了横拖被系统取消后确认页可能滞后的 P2。[阶段 2.3 实测记录](doc/environment-and-decisions.md#阶段-23-实测结果) · [PR #7](https://github.com/dowdah/iris-fit-android/pull/7)

阶段 3 已合入 `main`（`c13133e`），完成独立 Release APK 构建，并在专用实体机上验证脱离 Metro 的联网首次同步、缓存离线冷启动及断网重连与 Activity 重建恢复；用户侧交付 APK 自测通过。[真机构建和验证](doc/environment-and-decisions.md#真机构建和验证) · [阶段 3 实测记录](doc/environment-and-decisions.md#阶段-3-实测结果) · [PR #8](https://github.com/dowdah/iris-fit-android/pull/8)

阶段 4 的前摄实时预览已通过 Android 16 真机的独立 arm64 Release 验收。验证范围包括双模式与 GPU／CPU 四种组合、权限和前后台恢复、偏好持久化，以及照片试戴回归。商品详情与购物车的「试戴」入口也已在新版 APK 上复验。用户确认新版 APK 实测通过，PR #9 已 squash 合入 `main`（`844b5d7`）。[实时预览架构](doc/architecture.md#实时预览) · [阶段 4 实测记录](doc/environment-and-decisions.md#阶段-4-实测结果) · [PR #9](https://github.com/dowdah/iris-fit-android/pull/9)

阶段 5.1 已在 `codex/stage-5-architecture` 完成实时预览重构和真机验收。相机绑定和推理会话可分别恢复。相机失败后切换 GPU／CPU 仍可重试，CPU 初始化失败后停止逐帧尝试。两项修复均通过 Debug 故障注入，独立 Release APK 通过四种实时组合、权限和前后台恢复，以及照片与实时往返回归。[实时预览生命周期与重试](doc/architecture.md#生命周期与重试) · [阶段 5.1 实测记录](doc/environment-and-decisions.md#阶段-51-实测结果)

阶段 5.2–5.4 已拆分照片会话、选图恢复、目录同步和 Kotlin 存储职责。独立 Release 在 Android 16 真机验证了选图期间 Activity 重建、多层返回、覆盖安装兼容、缓存离线冷启，以及联网补齐镜片纹理。[系统架构](doc/architecture.md#模块与数据归属)

阶段 5.5 的启动器图标采用几何眼形与金色镜片。简体中文桌面显示「美瞳馆」，英文和默认显示 `Iris Fit`。同一份独立 Release APK 已在 Android 16 上验证双语桌面启动和运行。[阶段 5.5 集成验收](doc/environment-and-decisions.md#阶段-55-集成验收)

## 技术文档

- [系统架构](doc/architecture.md)：界面、商品数据与原生试戴模块的边界。
- [环境与技术选型](doc/environment-and-decisions.md)：技术栈、Android 工具链和构建步骤。
