# Iris Fit Android

Android 美瞳商城，支持照片试戴、前摄实时预览和同图多款对比。试戴用于预览镜片外观。照片与相机画面在设备上处理，账号、商品目录和镜片由同一个 Node.js 服务提供。收藏、购物车和模拟订单保存在设备上。

## 开发与检查

使用 [.nvmrc](.nvmrc) 指定的 Node.js 版本。Android 构建需要 JDK 17、Android SDK，以及正确设置的 `JAVA_HOME` 和 `ANDROID_HOME`。

```sh
npm ci
npm run check
npm run prebuild:android
npm run test:android
npm run build:android:arm64
npm run check:android:release
```

生成的 Android Studio 工程位于 `android/`。独立 Release 产物为 `android/app/build/outputs/apk/release/app-release.apk`。专用机连接并开启 USB 调试后，可用 `npm run android` 安装和启动开发版。

## 统一后端和真机联调

运行 `npm run server` 启动后端。默认地址为 `http://127.0.0.1:8787`，SQLite 沿用 `.expo/iris-fit-accounts.sqlite`。服务启动时校验随包目录和 PNG，将商品、规格、分类和镜片元数据事务性导入 SQLite。需要调整监听或存储时使用 `IRIS_FIT_HOST`、`PORT`（或 `IRIS_FIT_PORT`）和 `IRIS_FIT_DB`。

Android 构建通过 `EXPO_PUBLIC_IRIS_FIT_BACKEND_URL` 配置同一个账号、商品和纹理地址。缺省为本机地址，使用专用机时运行 `sh scripts/device-adb.sh reverse tcp:8787 tcp:8787`，联调结束后运行 `sh scripts/device-adb.sh reverse --remove tcp:8787`。公网构建在 Expo prebuild 和构建阶段都设置 HTTPS 地址。

- `GET /healthz`
- `POST /api/v1/accounts`、`POST /api/v1/sessions`
- `GET /api/v1/sessions/current`、`DELETE /api/v1/sessions/current`
- `GET /api/v1/catalog`、`GET /assets/lenses/<id>-<hash8>.png`

从已确认的商品仓库版本更新快照时，运行 `npm run catalog:import -- <商品版本的public/v1目录> <来源版本或URL> <新输出目录>`。校验通过后用生成目录更新 `server/catalog/snapshot`，与服务一起发布。回滚商品版本时恢复对应的旧发布包，继续使用原 SQLite 文件。

[历史真机验收及工具链记录](https://github.com/dowdah/iris-fit-android/blob/e2143e8288bad09415ad4a02c43130350f149b06/doc/environment-and-decisions.md)

[历史架构记录](https://github.com/dowdah/iris-fit-android/blob/e2143e8288bad09415ad4a02c43130350f149b06/doc/architecture.md)
