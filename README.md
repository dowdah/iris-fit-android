# Iris Fit Android

基于端侧人脸关键点检测的 Android 美瞳商城与照片 AR 试戴项目。照片试戴仅用于预览镜片外观。

## 首版范围

| 功能 | 交付内容 |
| --- | --- |
| 商城 | 从云端目录同步商品、分类、人工配置的首页推荐和镜片纹理。首次同步成功后可浏览本机缓存。无缓存时，商城提供联网重试入口。 |
| 照片试戴 | 从商品详情或购物车的单件商品发起，使用系统相册或前摄选取照片。应用在端侧定位虹膜和眼睑，按所选商品渲染镜片。可裁切出双眼细节时优先显示近景，并提供全图切换。在照片上或下方滑轨点按、拖动，可对比原图和试戴效果。换图失败时保留上一次成功的预览，可重新选图。 |
| 购物车 | 可添加、移除、调整数量和查看合计。同款数量上限为 99 件，达到上限时会提示。加购记录在重启后保留，下架商品可单独移除。购物车为本机模拟流程。 |
| 实时预览 | 不在首版范围内，可在照片试戴稳定后探索。 |

首版通过 GitHub Pages 提供静态商品目录。照片和试戴图像都留在手机上，临时预览随试戴会话清理。

## 项目状态

应用最低安装版本为 **Android 9（API 28）**。阶段 1 的照片试戴与阶段 2 的商城、试戴联动和本地购物车均通过了 Android 16 真机核心流程验收。[阶段 1 验收记录](https://github.com/dowdah/iris-fit-android/pull/3) · [阶段 2 实测记录](doc/environment-and-decisions.md#阶段-2-实测结果)

阶段 2.1 已合入主分支，更新了商城、详情和购物车界面，并将照片试戴绑定到所选商品、退出试戴时回到原入口。Android 16 真机已验证两条入口、同色商品各自的价格和加购归属、全图与双眼细节对比，以及选图期间 Activity 重建后的恢复。[阶段 2.1 实测记录](doc/environment-and-decisions.md#阶段-21-实测结果) · [PR #5](https://github.com/dowdah/iris-fit-android/pull/5)

阶段 2.2b 已合入主分支。Android 16 真机验证了云端同步、缓存回退、缺失纹理重试和下架商品处理。返回商城、购物车和详情时保留本次浏览位置，系统选图期间 Activity 重建后可恢复商品与多层返回路径。[阶段 2.2b 实测记录](doc/environment-and-decisions.md#阶段-22b-实测结果) · [PR #6](https://github.com/dowdah/iris-fit-android/pull/6)

阶段 2.3 完善了双眼出图、对比滑轨、换图失败恢复、加购反馈及精选画廊。Android 16 真机验证了拖动抬手即停、失败后继续对比旧照片、快速加购至 99 件，以及 TalkBack 调节比例和加购播报。草稿 PR 待人工核验。[阶段 2.3 实测记录](doc/environment-and-decisions.md#阶段-23-实测结果) · [PR #7](https://github.com/dowdah/iris-fit-android/pull/7)

当前开发版运行时连接本机 Metro。独立 APK 打包及其联网首次同步、缓存后的离线启动验证属于阶段 3。[真机构建和验证](doc/environment-and-decisions.md#真机构建和验证)

## 技术文档

- [系统架构](doc/architecture.md)：界面、商品数据与原生试戴模块的边界。
- [环境与技术选型](doc/environment-and-decisions.md)：技术栈、Android 工具链和构建步骤。
