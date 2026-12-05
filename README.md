# Iris Fit Android

Android 美瞳商城，支持照片试戴、前摄实时预览和同图多款对比。试戴用于预览镜片外观。照片与相机画面在设备上处理，账号、商品目录和镜片由同一个 Node.js 服务提供。收藏、购物车和模拟订单保存在设备上。

## 开发与检查

使用 [.nvmrc](.nvmrc) 指定的 Node.js 版本。Android 构建需要 JDK 17、Android SDK，以及正确设置的 `JAVA_HOME` 和 `ANDROID_HOME`。

```sh
npm ci
npm run check
npm run prebuild:android
npm run test:android
```

生成的 Android Studio 工程位于 `android/`。构建连接线上服务的 ARM64 Release 时，显式设置后端的 HTTPS 地址。

```sh
export EXPO_PUBLIC_IRIS_FIT_BACKEND_URL=https://iris-fit.dowdah.com
npm run prebuild:android
npm run build:android:arm64
npm run check:android:release
```

产物位于 `android/app/build/outputs/apk/release/app-release.apk`。Release 构建和 APK 检查都会拒绝缺失、无效或回环地址。CI 用保留的测试域名验证构建和打包结果。

## 统一后端和真机联调

运行 `npm run server` 启动后端。默认地址为 `http://127.0.0.1:8787`，SQLite 沿用 `.expo/iris-fit-accounts.sqlite`。服务启动时校验随包目录和 PNG，将商品、规格、分类和镜片元数据事务性导入 SQLite。需要调整监听或存储时使用 `IRIS_FIT_HOST`、`PORT`（或 `IRIS_FIT_PORT`）和 `IRIS_FIT_DB`。

Android 通过 `EXPO_PUBLIC_IRIS_FIT_BACKEND_URL` 配置账号、商品和纹理共用的地址。连接专用机后，在另一个终端显式设置回环地址并启动开发版。

```sh
export EXPO_PUBLIC_IRIS_FIT_BACKEND_URL=http://127.0.0.1:8787
npm run prebuild:android
sh scripts/device-adb.sh reverse tcp:8787 tcp:8787
npm run android
```

联调结束后运行 `sh scripts/device-adb.sh reverse --remove tcp:8787`。从联调切换到 Release 时，在设置 HTTPS 地址后重新运行 prebuild。

- `GET /healthz`
- `POST /api/v1/accounts`、`POST /api/v1/sessions`
- `GET /api/v1/sessions/current`、`DELETE /api/v1/sessions/current`
- `GET /api/v1/catalog`、`GET /assets/lenses/<id>-<hash8>.png`

线上目录快照随本仓库的 `server/catalog/snapshot` 发布。从已确认的商品源目录生成新快照时，运行 `npm run catalog:import -- <源目录> <来源版本或URL> <新输出目录>`。源目录需要包含 `catalog.json` 和 `lenses/`。校验通过后用生成目录更新快照。回滚商品版本时恢复对应的旧发布包，继续使用原 SQLite 文件。

## Railway 部署

从仓库根目录使用 `Dockerfile` 构建后端。Railway 服务使用单实例，挂载持久卷到 `/data`，SQLite 默认写入 `/data/irisfit.sqlite`。启动时缺少可写的卷会退出。服务监听 Railway 注入的 `PORT`，在 Railway 服务设置中将健康检查路径设为 `/healthz`。镜片 PNG 由同一服务提供，随镜像发布。

在 Railway 的 Public Networking 添加 `iris-fit.dowdah.com`，按控制台给出的 CNAME 和 TXT 记录配置 DNS。上线后用 HTTPS 检查 `/healthz` 和 `/api/v1/catalog`，并验证服务重启后原有账号和会话仍可使用。

[历史真机验收及工具链记录](https://github.com/dowdah/iris-fit-android/blob/e2143e8288bad09415ad4a02c43130350f149b06/doc/environment-and-decisions.md)

[历史架构记录](https://github.com/dowdah/iris-fit-android/blob/e2143e8288bad09415ad4a02c43130350f149b06/doc/architecture.md)
