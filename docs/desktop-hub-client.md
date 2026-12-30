# Kongdesktop 客户端

## 默认客户端与本机联调

在 Windows x64 运行构建目录中的 `KongdesktopShell.exe`，保留同目录的 `ui`、依赖库和资源。如有旧实例，请先从托盘退出。可拖动窗口边框或四角调整尺寸。未登录时可使用本地和设置，探索及个人中心提供登录入口。手机号验证成功后，只有 `creatorStatus=ACTIVE` 的账号才显示创作者中心。

客户端界面由 `StageMockHub.cmake` 复用[桌面原型](design/desktop-hub/index.html)的界面和本地交互，构建时将社区入口换成 `native-rebuild/ui/hub/v2/` 的联网实现。直接打开设计 HTML 仍使用样例数据，无法验证本机接口或原生桥接。

- 默认服务地址为 `http://127.0.0.1:49080/app-api/kong`。要更换地址，在 CMake 配置时传入 `-DKONGDESKTOP_HUB_API_ORIGIN=https://目标主机` 并重新构建。仅支持 HTTPS 源和本机 127.0.0.1 的 HTTP 端口，地址不含路径。对象存储读域名使用 `QINIU_PUBLIC_ORIGIN`。
- kong-server 仓库的 `docs/desktop-hub-v2/frontend-handoff.md` 提供开发服务启动方式、测试账号和验证码。接口契约见 `yudao/docs/apifox/kong-desktop-v2.openapi.json`。客户端访问 App API，租户为 1，访问令牌和刷新令牌仅保存在窗口内存中。设备标识保存在本机。网络失败会显示错误。
- 分享码可在侧栏输入，也可粘贴到探索搜索框后按回车。解析后先看详情，点击获取才加入个人中心。作品文件按账号缓存在 WebView2，导出时核对版本、长度和 SHA-256。本机下载状态及版本检查只覆盖该缓存。组件包下载后需要从本地导入。云端布局 JSON 和本地快照格式不同。
- 测试库的合成封面可直接查看。上传、文件下载与正式投稿需要可用的对象存储和真实资源。联系方式变更需要相应的验证码通道。设置内检查更新调用 `/releases/latest`，使用当前构建号。备份页没有对应的社区接口。
- 作品评价中的「晒桌面」在单屏时直接截图，多屏时选择显示器；截图期间隐藏客户端，截图后恢复显示，但其他可见窗口仍会被截入。图片先作为评价附件预览，发布评价时才上传；单张图片不超过 10 MB。

- 本地页连接原生桌面会话。组件启停、参数、插件授权、安装与卸载、皮肤、模板和壁纸都使用本机数据。关闭窗口后，正在使用的组件可在托盘继续运行。测试请使用独立的验证程序。
- 组件列表中，多实例组件用减号和加号调整运行数量，右侧开关控制整组。减号保留实例设置，加号优先恢复。桌面收纳按窗口调整，合并为标签的集合随所属窗口一起隐藏或恢复。单实例组件只显示开关。
- 在组件详情中用分段按钮切换实例。独立桌面组件的「组件参数」读取安装包中的字段，并提供桌面位置、不透明度和锁定位置。暂停后可编辑已保留实例，重新开启时生效。「运行诊断」提供状态和实例管理。

## 构建和验证

在已配置 MSVC x64、Ninja、CMake、Node.js、Edge 和 WebView2 Runtime 的环境中，从仓库根目录运行。独立构建目录可避免覆盖正在使用的客户端。

```powershell
cmake -S native-rebuild -B build-artifacts/hub-client -G Ninja -DCMAKE_BUILD_TYPE=Debug
cmake --build build-artifacts/hub-client --target KongdesktopShell KongdesktopHubFixture KongdesktopLocalFixture kongdesktop-desktop-hub-window-test
ctest --test-dir build-artifacts/hub-client -R '^kongdesktop-desktop-hub-window-test$' --output-on-failure
npm install --prefix build-artifacts/hub-tools playwright pngjs pixelmatch@5
$env:NODE_PATH = (Resolve-Path build-artifacts/hub-tools/node_modules).Path
node --test native-rebuild/ui/tests/desktop-hub.test.js native-rebuild/ui/tests/ui-staging.test.js
node native-rebuild/ui/tests/hub-local.cjs build-artifacts/hub-client --instances
node native-rebuild/ui/tests/hub-local.cjs build-artifacts/hub-client --extensions
node native-rebuild/ui/tests/mock-hub-host.cjs
node native-rebuild/ui/tests/hub-api.cjs
```

`hub-api.cjs` 使用隔离的 WebView2 窗口访问本机开发服务。运行前在当前终端通过环境变量设置 `KONG_TEST_CODE`，以及 `KONG_TEST_READER` 和 `KONG_TEST_CREATOR` 中至少一个手机号。测试使用开发库的样例计数。仅在隔离库可选设置 `KONG_TEST_WRITES=1`，普通账号测试会切换并还原点赞、收藏，生成和撤销分享码，保留已撤销历史。创作者测试会新建、修改并删除临时草稿。

`hub-local.cjs` 通过 KongdesktopLocalFixture 验证原生会话，数据保存在构建目录的 hub-test-data 下。旧的 `mock-hub-parity.cjs` 截图脚本和报告使用离线原型样例，不适用于联网流程。
