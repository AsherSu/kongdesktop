# Kongdesktop 客户端

## 默认客户端与本机联调

在 Windows x64 运行构建目录中的 `KongdesktopShell.exe`，保留同目录的 `ui`、依赖库和资源。如有旧实例，请先从托盘退出。可拖动窗口边框或四角调整尺寸。未登录时可使用本地和设置，探索及个人中心提供登录入口。手机号验证成功后，只有 `creatorStatus=ACTIVE` 的账号才显示创作者中心。

默认构建沿用 `KONGDESKTOP_HUB_MOCK=ON` 这个历史选项名。`StageMockHub.cmake` 复用[桌面原型](design/desktop-hub/index.html)的界面和本地交互，构建时将社区入口换成 `native-rebuild/ui/hub/v2/` 的联网实现。直接打开设计 HTML 仍使用样例数据，无法验证本机接口或原生桥接。

- 默认服务地址为 `http://127.0.0.1:49080/app-api/kong`。要更换地址，在 CMake 配置时传入 `-DKONGDESKTOP_HUB_API_ORIGIN=https://目标主机` 并重新构建。仅支持 HTTPS 源和本机 127.0.0.1 的 HTTP 端口，地址不含路径。对象存储读域名使用 `QINIU_PUBLIC_ORIGIN`。
- kong-server 仓库的 `docs/desktop-hub-v2/frontend-handoff.md` 提供开发服务启动方式、测试账号和验证码。接口契约见 `yudao/docs/apifox/kong-desktop-v2.openapi.json`。客户端访问 App API，租户为 1，访问令牌和刷新令牌仅保存在窗口内存中。设备标识保存在本机。网络失败会显示错误。
- 分享码可在侧栏输入，也可粘贴到探索搜索框后按回车。解析后先看详情，点击获取才加入个人中心。作品文件按账号缓存在 WebView2，导出时核对版本、长度和 SHA-256。本机下载状态及版本检查只覆盖该缓存。组件包下载后需要从本地导入。云端布局 JSON 和本地快照格式不同。
- 测试库的合成封面可直接查看。上传、文件下载与正式投稿需要可用的对象存储和真实资源。联系方式变更需要相应的验证码通道。设置内检查更新调用 `/releases/latest`，使用当前构建号。备份页没有对应的社区接口。

- 本地页连接原生桌面会话。组件启停、参数、插件授权、安装与卸载、皮肤、模板和壁纸都使用本机数据。关闭窗口后，正在使用的组件可在托盘继续运行。测试请使用独立的验证程序。
- 组件列表中，多实例组件用减号和加号调整运行数量，右侧开关控制整组。减号保留实例设置，加号优先恢复。桌面收纳按窗口调整，合并为标签的集合随所属窗口一起隐藏或恢复。单实例组件只显示开关。
- 在组件详情中用分段按钮切换实例。独立桌面组件的「组件参数」读取安装包中的字段，并提供桌面位置、不透明度和锁定位置。暂停后可编辑已保留实例，重新开启时生效。「运行诊断」提供状态和实例管理。

## 构建和验证

在已配置 MSVC x64、Ninja、CMake、Node.js、Edge 和 WebView2 Runtime 的环境中，从仓库根目录运行。独立构建目录可避免覆盖正在使用的客户端。

```powershell
cmake -S native-rebuild -B build-artifacts/hub-client -G Ninja -DCMAKE_BUILD_TYPE=Debug -DKONGDESKTOP_HUB_MOCK=ON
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

## 可选的独立界面构建

以下说明仅适用于显式配置 `-DKONGDESKTOP_HUB_MOCK=OFF` 的另一套界面及其测试。

主程序使用 `native-rebuild/apps/shell/desktop_application.cpp` 和 WebView2。页面入口为 `native-rebuild/ui/index.html`，由 `ui/app.js` 挂载 `ui/hub/hub.js`。设计稿目录不参与运行。安装器不再注册登录协议，启动参数只接受正常启动和托盘启动。

### 接口和配置

社区契约位于 kong-server 仓库的 `yudao/docs/apifox/kong-desktop-v2.openapi.json`，模型与业务约定见 `docs/desktop-hub-v2/`。这里只接 App 端。发布前需要部署对应的 Java 服务、短信和对象存储。

| 配置 | 当前取值及用途 |
| --- | --- |
| 服务地址 | `native-rebuild/ui/service-endpoints.js` 中的 `BACKEND_ORIGIN`，默认 `https://backend.kongdesktop.ashersu.cn`。修改后重新运行 CMake |
| 社区请求 | `/app-api/kong`，租户头 `tenant-id: 1`。登录使用手机号验证码，授权信息仅保存在当前管理窗口内存中 |
| 作品文件 | 可用 CMake 参数 `QINIU_PUBLIC_ORIGIN` 添加一个 HTTPS 存储源。上传表单和下载票据由服务端下发，存储请求不携带账号令牌 |
| 客户端更新 | WinHTTP 请求 `/app-api/kong/releases/latest`，默认渠道 STABLE、架构 X64、构建号 100。正式构建时递增 `KONGDESKTOP_BUILD_NO`。安装包必须是服务同源的 `/downloads/*.exe`，不带查询参数 |

服务端需要允许来源 `https://kongdesktop.local` 的跨域请求及 OPTIONS 预检，允许 GET、POST、PUT、DELETE 和 Content-Type、Authorization、tenant-id、Idempotency-Key 请求头。存储服务需允许该来源上传、读取文件。若上传与下载使用不同域名，需分别纳入页面内容安全策略。

本地页面无需登录。探索和个人中心会先引导登录，只有 `creatorStatus=ACTIVE` 的账号能进入创作者中心。权限与作品归属也必须在服务端校验。失败时页面展示错误，不回退到旧商城或旧账号服务。

### 构建与验证

在项目根目录使用已配置 Visual Studio x64 环境、CMake 和 Ninja 的终端。应用为单实例，启动调试版前先退出托盘中的旧实例。保留构建目录内的 UI、依赖库和资源。

```powershell
cmake -S native-rebuild -B build-artifacts/hub-online -G Ninja -DCMAKE_BUILD_TYPE=Debug -DKONGDESKTOP_HUB_MOCK=OFF
cmake --build build-artifacts/hub-online --target KongdesktopShell kongdesktop-desktop-hub-window-test kongdesktop-application-settings-update-test kongdesktop-widget-plugin-test kongdesktop-templates-test kongdesktop-shell-activation-test
ctest --test-dir build-artifacts/hub-online -R '^kongdesktop-(desktop-hub-window|application-settings-update|widget-plugin|templates|shell-activation)-test$' --output-on-failure
node --test native-rebuild/ui/tests/desktop-hub.test.js native-rebuild/ui/tests/ui-staging.test.js
node native-rebuild/ui/tests/desktop-hub-browser.cjs build-artifacts/hub-online/ui
```

最后一项需要本机安装 Edge，Node 能解析 Playwright。它拦截全部请求，使用模拟的 WebView2 消息和接口响应，覆盖模板保存、查看和删除，以及登录、作品获取、评价、消息、投稿与退出。真实 WebView2 窗口由 CTest 单独验证。线上验收仍需真实账号、短信、文件存储和审核环境。

### 当前限制

- 下载时核对版本、字节数与 SHA-256。组件和皮肤保存为 `.kong` 后从本地安装。下载更新检查只覆盖本次会话校验过的文件。
- 云端模板为布局 JSON，本地模板和备份为原生 ZIP 快照。两者尚不能直接互相应用。设置中的备份保存本地桌面布局和组件设置，排除待办、账号与剪贴板。
- 晒桌面使用选图预览，点击发布后提交。新页面使用简体中文。
