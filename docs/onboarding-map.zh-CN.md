# Kongdesktop 目录地图与接手路线

> 快照：2026-12-23 02:17（Asia/Shanghai）。`HEAD` 为 `9b7020b`，工作区还有大量未提交改动：SDK 的 `v2/` 已迁回 `src/`，`V2.md`、`sdk.js`、`widget.d.ts` 被删除，`performance` 改成 `widget.tsx`，文档仍在更新。  
> 先读本文建立地图；运行时的进程、分层和链路见另一份架构分析。

## 0. 先记住四句话

1. **`native-rebuild/` 是产品本体**：C++17 的 Win32 客户端、WebView2 管理界面、测试、打包。日常 90% 的改动落在这里。
2. **`kong-render/` 是插件运行时的一半**：Rust + QuickJS 的脚本宿主、保留树布局、命中测试、动画和 FFI。构建为 `KongPluginHost.exe` 与 `kong_render.lib`。
3. **`kong-plugin-sdk/` 是插件作者态**：TSX 源码 → esbuild IIFE → `.kong`；还包含 CLI、MCP、schema、预览、15 个示例模板。
4. **`kong-skills/`、`docs/`、`.agents/` 是知识与规范，不是运行时**；真正不要手改的是 `build-artifacts/`、`dist/`、`target/`、`cmake-build-debug/`、`node_modules/`、`vendor/` 和生成文件（见第 7 节）。

## 1. 仓库根目录

| 路径 | 作用 | 接手提示 |
| --- | --- | --- |
| `native-rebuild/` | C++ 客户端：app 入口、业务层、Windows 实现、界面、测试、构建与打包 | **主战场，先读** |
| `kong-render/` | Rust 渲染引擎 + `KongPluginHost.exe` | 改插件运行时 / 布局 / GPU 场景时必读 |
| `kong-plugin-sdk/` | 独立 Widget SDK：CLI、MCP、编译器、契约 schema、模板示例 | 改组件制作、`.kong` 包、权限时必读 |
| `kong-skills/` | 给编程助手（Codex 等）的组件制作 Skill 与第三方设计 Skill | 写组件 / 改 AI 制作体验时读 |
| `docs/` | 设计、复盘、市场、研究笔记、图标与截图资产 | 选读；部分文档状态滞后 |
| `.github/` | 唯一的 `workflows/release.yml`：构建 → GitHub Release → R2 上传 | 发布 / 版本问题才看 |
| `.agents/` | 仓库内给 agent 用的设计类 Skill（canvas-design、create-game-assets、motion-design） | 做美术 / 动效时读 |
| `.idea/` | JetBrains/IDE 本地工程配置，已在 `.gitignore` | 可忽略 |
| `build-artifacts/` | 构建输出、测试日志、下载依赖、历史打包产物（体积最大，已被忽略） | **可忽略；可删除重建** |
| `dist/` | 已生成的 SDK 压缩包 / 解压验证副本 | 不手改；由 `kongdesktop-widget-sdk` 目标重建 |
| `README.md` | 产品介绍、用户快速开始、插件开发入口、许可 | 第一份读 |
| `BUILDING.md` | 环境、编译、测试、SDK 打包、音乐运行时、目录结构 | 第二份读 |
| `SOURCE-REVISION.txt` | 客户端 / SDK 版本标记 | 发版时核对 |
| `LICENSE` / `THIRD-PARTY.md` | PolyForm Noncommercial License 1.0.0 与第三方组件/许可说明 | 发包前核对 |
| `.gitignore` / `.gitattributes` | 忽略规则与行尾/属性 | 避免把生成产物提交进去 |

## 2. `native-rebuild/` — C++ 客户端

### 2.1 顶层

| 路径 | 作用 |
| --- | --- |
| `CMakeLists.txt` / `CMakePresets.json` | CMake 工程与 `windows-release` / `windows-debug` 预设；总入口包含 `cmake/` 各层 |
| `cmake/` | 构建逻辑（见 2.8） |
| `apps/` | 每个可执行程序的入口（见 2.2） |
| `core/` | 平台无关的领域层：模型、编解码、协议、持久化（见 2.5） |
| `platform/windows/` | Windows 实现：Win32 窗口、D3D11/D2D、WebView2、mpv、音频、Explorer 集成（见 2.6） |
| `ui/` | WebView2 里的管理界面：原生 ES 模块，无打包器（见 2.7） |
| `tests/` | 318 个 C++ 单元测试 + PowerShell/Node 架构和打包测试（见 2.9） |
| `tools/` | 版本、发布、签名、开源导出、素材生成、诊断脚本（见 2.10） |
| `packaging/` | Inno Setup 安装脚本、安装语言、通知身份 MSIX 元数据 |
| `licenses/` | 随包分发的第三方许可文本（由发布脚本整理，勿当源文件改） |
| `music-runtime/` | Folia 在线音乐运行库（Node 侧）与适配器；仅内置播放器验证链路使用，发布脚本默认不含 `MusicHost` |
| `vendor/` | 第三方源码/预编译：`nlohmann`、`miniz`、`dr-flac`、`mpv-include`、`taskbar-runtime`、`wallpaper-runtime` |
| `.idea/`、`cmake-build-debug/` | IDE 配置 / 本机构建缓存 | 忽略 / 可删 |

### 2.2 `apps/` — 可执行程序

| 目录 | 产物 | 作用 |
| --- | --- | --- |
| `shell/` | `KongdesktopShell.exe` | **主程序**：组合根、托盘、管理窗口、所有 Session；`plugins/` 是插件容器/宿主（见 2.3、2.4） |
| `launcher/` | `KongdesktopLauncher.exe` | 兼容旧快捷方式：原样转发参数到同目录 `Shell`，自己不做业务 |
| `plugin-preview/` | `KongPluginPreview.exe`、`KongPluginBenchmark.exe` | 不启动整个 Shell 的独立预览 / 基准工具（`EXCLUDE_FROM_ALL`） |
| `gpu-compiler/` | `KongGpuCompiler.exe` | 短生命周期材质编译器：接收共享内存里的 HLSL → D3DCompiler 字节码 |
| `music-host/` | `KongdesktopMusicHost.exe` | 可选内置播放器的音频宿主；普通发布不带它 |
| `codex_bridge/` | `KongdesktopCodexBridge.exe` | Codex hook 小工具：stdin JSON → `WM_COPYDATA` 转发给同目录 Shell |
| `setup-shutdown/` | `KongdesktopSetupShutdown.exe` | 安装 / 卸载时停止运行中的 Kongdesktop、清理旧音乐运行时 |
| `weather-fetch/` | `KongWeatherFetch.exe` | 显式开发者探针，复用生产天气后端，不读写用户配置 |

`apps/shell/plugins/performance/` 是内置性能组件的 TSX 源码（编译进 Shell），也是 TSX 插件链路的参考实现。

### 2.3 `apps/shell/` — 主程序与会话层

| 文件/组 | 作用 |
| --- | --- |
| `main.cpp` | `WinMain` → `RunDesktopApplication()` |
| `desktop_application.{h,cpp}` | **组合根**（约 1,944 行）：建窗口/托盘/Session、分发 `PageCommand`、插件管理、生命周期、功能开关 |
| `desktop_service_lifecycle.*` | 启动恢复 / 关停顺序 / 失败重试 |
| `*_session.{h,cpp}` | 每功能一个会话：clock、calendar、performance、pomodoro、countdown、moments、spectrum、almanac、weather、todayTodo、dynamicIsland、dock、organizer、notes、wallpaper、account、music*、applicationSettings、minimizeAnimation、radial、taskbar、updateNotification… |
| `widget_instances.h`、`widget_pages.h` | 多实例设置组件的泛型容器、初始快照与命令路由；新多实例组件优先往 `addWidget` 注册 |
| `desktop_templates.*`、`store_catalog_client.*`、`store_download.*` | 我的桌面模板库、商店目录、下载 |
| `diagnostic_*`、`resource_snapshot.*`、`self_check.*` | 运行诊断、资源快照、自检 |
| `wallpaper_*`、`island_*`、`external_lyrics.*`、`todo_board.*` | 壁纸会话/资源监控、灵动岛适配、外部歌词、待办板 |

常用入口：`main.cpp` → `desktop_application.cpp` 的 `ConfigureServiceLifecycle()` 和 `Run()`；再看一个简单 Session（如 `clock_session`）即可理解「原生状态 → 页面 → 命令 → 状态回发」。

### 2.4 `apps/shell/plugins/` — 组件（插件）子系统

| 文件/组 | 作用 |
| --- | --- |
| `widget_catalog.{h,cpp}` | **`.kong` 合同校验器**：解析 JSON、contract/能力/权限、完整性摘要、大小与数量上限、GPU 资源；产出共享的 `Package` |
| `plugin_installer.*` | 本地 `.kong` 安装 / 更新 / 卸载与 profile 落盘 |
| `plugin_instance_registry.*` | 桌面组件 / 嵌入插槽的实例索引与设置复制（UUID 暂存后原子替换） |
| `desktop_widgets.*` | **桌面窗口容器**：每个实例的窗口、启动、休眠、升级试用、失败回滚（`Trial`） |
| `embedded_widget_host.*` | **嵌入容器**：Dock 项、灵动岛紧凑/展开/通知、性能插槽等 |
| `widget_host.{h,cpp}`、`widget_scene.h`、`widget_state.h` | **每实例引擎**：工作线程、与 `KongPluginHost.exe` 的行/二进制协议、30 ms 事件预算、KGP1、状态保存、渲染与输入调度 |
| `widget_patch_wire.h` | KGP1 增量补丁编解码（Rust `patch_wire.rs` 的 C++ 对端） |
| `widget_game.h`、`widget_patrol.h`、`widget_obstacles.h` | 游戏控制输入 / 音频提示音；F8 桌面巡游；读取桌面图标匿名矩形避障 |
| `widget_media.*`、`widget_docker.*` | 媒体与 Docker 数据源适配 |
| `plugin_data_service.h` | 数据字段→权限映射辅助 |
| `plugin_options.*`、`plugin_settings.*`、`plugin_runtime_log.h` | 插件中心命令、组件设置、运行日志 |
| `instance_description.h` | 实例描述 / 统计的公共序列化 |
| `widget_contract.h`、`widget_fields.inc`、`widget_properties.inc`、`widget_actions.inc` | **生成文件**：由 `kong-plugin-sdk/src/generate.mjs` 从 schema 生成，勿手改 |
| `performance/` | 内置性能组件的 TSX 源码（manifest + widget.tsx） |

### 2.5 `core/` — 平台无关领域层（34 个目录）

| 目录 | 作用 |
| --- | --- |
| `account/` | 账号模型、JWT、安全、后端端口；`account/isolated/` 是隔离后端的 CMake 片段 |
| `almanac/` | 黄历数据与规则 |
| `application_settings/` | 应用设置模型、偏好编解码、更新策略、界面缩放 |
| `bridge/` | 旧 MessageRouter / 平台桥接；**已不在常规 Shell 主流程，只编进测试目标**，阅读可跳过 |
| `calendar/` | 日历模型、农历、日期、日历设置、提醒/待办联动 |
| `clock/` | 时钟类型与控制器 |
| `countdown/` | 倒数日事件类型（实现主要在 Session / View） |
| `desktop_icons/` | 桌面图标整理策略、输入、存储 |
| `diagnostics/` | 诊断数据模型 |
| `dock/` | Dock 模型（`dock_model.*`） |
| `dynamic_island/` | 灵动岛模型、紧凑/展开组件、Codex 活动 |
| `glass/` | 毛玻璃/材质的领域接口、几何与服务 |
| `gpu/` | `compiler_protocol.h`：GPU 编译进程的共享内存布局（C++ 两端共用） |
| `lifecycle/` | 服务容器与生命周期接口 |
| `minimize_animation/` | 最小化动画模型与偏好存储（功能当前被隐藏） |
| `music/` | 音乐模型、歌单/曲库、歌词、在线、背景、偏好、provider 账户（最大领域模块；内置播放器默认不进发布） |
| `notes/` | 便签存储（功能当前被隐藏） |
| `organizer/` | 桌面整理：模型、存储、交互、桌面组织 |
| `performance/` | CPU / 内存 / GPU / 网络指标快照结构 |
| `pomodoro/` | 番茄钟计时器 |
| `radial/` | 轮盘菜单模型（功能当前被隐藏） |
| `reminder/` | 提醒账本 |
| `screenshot/` | 截图编辑器数据模型 |
| `settings/` | `IFileStore`、文件存储、通用设置编解码、配置迁移 |
| `spectrum/` | 频谱状态 / 配置模型 |
| `taskbar/` | 任务栏控制器、状态与存储 |
| `todo/` | 待办类型、模型、仓库、编解码、时间、Todo Sheet |
| `ui/` | **页面协议层**：`page_bridge.*` 解析页面命令、各页面子协议、原始窗口布局（与 `ui/bridge.js` 对端） |
| `update_notification/` | 更新提示模型 |
| `wallpaper/` | 壁纸目录、库、播放偏好、服务 |
| `weather/` | 天气模型、QWeather、位置、地点、Provider、偏好 |
| `webview/` | WebView 宿主抽象接口 |
| `widget/` | 内置组件偏好、几何吸附、注册表、服务；`preference_files.h` 是通用文件事务（.tmp/.bak/.corrupt） |
| `window/` | 窗口类型、几何、屏幕适配、窗口服务 |

> 规则：`core/` **不依赖 Win32 或上层**；跨平台边界检查会拦住 `windows.h` 和 `platform → apps` 的反向依赖。

### 2.6 `platform/windows/` — Windows 实现（30 个目录 + 根文件）

| 目录 | 作用 / 代表文件 |
| --- | --- |
| `account/` | HTTP、凭据、头像、协议注册、时钟 |
| `almanac/` | 黄历视图 |
| `application_settings/` | 开机启动任务、更新传输、偏好文件 |
| `calendar/` | 原生日历窗口、渲染器、待办 Sheet / 编辑器、tooltip |
| `clock/` | 原生时钟窗口与渲染器 |
| `control_center/` | 控制中心窗口、系统控制、网络控制 |
| `countdown/` | 倒数日视图 |
| `desktop_icons/` | 桌面图标运行时与端口（Explorer 交互） |
| `diagnostics/` | 运行时日志 |
| `dock/` | Dock 窗口、启动台（Launchpad）、图标来源、桌面层 |
| `dynamic_island/` | 灵动岛窗口（约 4k 行）、通知接收、Codex/开发者/布局面板、预览、主题资源 |
| `material/` | 材质引擎：D3D11/D2D、Acrylic 背景、HLSL `materials/`、材质编译与截图 |
| `minimize_animation/` | 最小化动画 hook / host / runtime；`upstream/` 是第三方注入实现（当前功能隐藏） |
| `moments/` | 时刻视图播放器 |
| `music_providers/` | QQ / 网易云 / 酷狗账号与播放适配 |
| `notes/` | 便签页面与桌面便签视图 |
| `organizer/` | 桌面整理视图、拖放目标、图标客户端与 `organizer_icon_host` 辅助进程 |
| `performance/` | 性能采样器、监控器、视图 |
| `pomodoro/` | 番茄钟视图 |
| `radial/` | 轮盘菜单窗口与快捷键 |
| `reminder/` | 提醒展示、运行、注意力提示 |
| `screenshot/` | 截图编辑器、渲染、图像 |
| `spectrum/` | 音频回环捕获与频谱视图 |
| `taskbar/` | 任务栏运行时 / core 进程 / 框架与恢复（基于 TranslucentTB 2026.1，源码在 vendor） |
| `today_todo/` | 今日待办视图 |
| `todo/` | Windows 本地时间适配 |
| `update_notification/` | 更新提示展示 |
| `wallpaper/` | 壁纸下载、静态图、封面、媒体服务器、`kongdesktop_mpv_stream.cpp`（注入 mpv 的插件） |
| `weather/` | 天气 HTTP、后端、worker、视图、样式、tooltip、assets |
| `widget_ui/` | **组件渲染核心**：`widget_canvas.*`（D2D/软件光栅）、`native_widget_window.*`（分层窗口/穿透/命中）、`widget_gpu_*`（保持/场景/资源/呈现服务）、菜单、取色器、DirectWrite 文本编辑、窗口层级策略 |

根目录下的跨领域文件同样重要：`webview_page_window.cpp`（管理页 WebView2 宿主与消息桥）、`mpv_process_controller.cpp`（mpv 生命周期）、`application_tray.cpp`、`rounded_window_surface.cpp`、`display_monitors.cpp`、`ui_integrity.cpp`、`webview2_runtime.cpp`、`shell_activation.cpp`、`local_settings_file_store.cpp`、`music_*`（音频引擎、在线 provider、桌面媒体控制、本地曲库、FLAC 解码），以及遗留的 `native_home_window.cpp`。

### 2.7 `ui/` — WebView2 管理界面

顶层 6 个 HTML：`index.html`（主管理页）、`control-center.html`、`notes.html`、`todo-editor.html`、`music.html`、`dynamic-island-preview.html`（开发预览，不会进发布）；顶层 JS 约 5 万行以内、28k 行级管理脚本。

| 文件/目录 | 作用 |
| --- | --- |
| `app.js`、`pages.js`、`state.js`、`titlebar.js`、`bridge.js` | 主控入口、页面模板、前端状态、标题栏、**页面↔原生协议（校验 + postMessage + 订阅）** |
| `clock.js`、`calendar.js`、`weather.js`、`dock.js`、`dynamic-island.js`、`performance.js`、`todo-board.js`、`wallpapers.js`、`account.js`、`publisher.js`、`template-store.js`… | 各功能页面/设置面板 |
| `design/` | 壳层导航、主题与市场样式（`shell.css/js`、`market.css`；被 `app.js`/`pages.js` 使用） |
| `editor/` | 模板编辑器（组件选项、参数、预览、工作区） |
| `assets/` | 图标、字体、图片、商店/天气/通知等静态资源；其下 `dock/`、`fonts/`、`icons/`、`island-preview/`、`island-styles/`、`moments/`、`music/`、`notifications/`、`sources/`、`store/`、`weather/` |
| `music-visualizers/`、`music-background/`、`music-effects/`、`music-material/` | Folia 系音乐可视化 / 背景 / 特效 / 材质（大量生成资源与参考源码）；普通发布默认不打包 |
| `music-provider-qr/` | 音乐平台扫码登录用的 QR 编码器及许可证 |
| `tests/` | 193 个 JS / DOM 测试与 fixtures |
| `tools/` | 用 esbuild 从 `source/` 重新生成音乐特效包的脚本 |
| `vendor/` | `notes-editor`（Tiptap 类）与 `notes-math`（KaTeX）等第三方前端库 |

打包规则在 `native-rebuild/cmake/StageUi.cmake`：过滤 tests/tools/reference、默认排除内置播放器资源、给 CSP 注入后端源，并生成 UI 完整性清单和 `ui-recovery`。

### 2.8 `cmake/` — 构建图

| 文件 | 作用 |
| --- | --- |
| `LayerCore.cmake` | `kongdesktop-core` 静态库源列表 |
| `LayerPlatform.cmake` | `kongdesktop-platform-windows` 及多个平台静态库 / `kongdesktop-mpv-stream` DLL |
| `LayerSessions.cmake` | 各 Session 静态库、`kongdesktop-desktop-application` |
| `LayerApps.cmake` | 各可执行程序、链接关系 |
| `WidgetPlugins.cmake` | 调 Cargo 构建 `KongPluginHost.exe` + `kong_render.lib`；`KongGpuCompiler`；`KongPluginPreview/Benchmark`；内置 performance 组件的生成头；`kongdesktop-widget-sdk` 打包目标 |
| `StageUi.cmake` | 过滤/复制 UI、注入 CSP 与后端源、生成完整性头 |
| `StageTaskbar.cmake` | 任务栏运行时载荷准备 |
| `Backend.cmake` + `core/service_endpoints.h.in` | 从 `ui/service-endpoints.js` 解析后端域名并生成 C++ 头 |
| `WebView2Sdk.cmake` | 下载/校验固定版本 WebView2 SDK |
| `Account.cmake`、`ApplicationSettings.cmake`、`Dock.cmake`、`DynamicIsland.cmake`、`Radial.cmake`、`UpdateNotification.cmake` | 大功能的专用源列表 / 测试目标 |
| `NativeWarnings.cmake` | MSVC 警告选项 |

### 2.9 `tests/`

- `unit/`：318 个 C++ 单测文件及 `CMakeLists.txt` / `architecture_tests.cmake` / feature-specific cmake；`support/` 是测试支撑。
- `scripts/`：43 个 PowerShell 脚本（安装包、UI 完整性、资源测量、引用截图等）与 Node 架构/对照脚本（`source-boundaries-test.mjs`、`launcher-test.mjs` 等）。
- `tools/`：两个 C++ 诊断探针（音乐 runtime / 诊断）。
- `fixtures/`：安装器重启/替换等夹具。

### 2.10 `tools/`、`packaging/`、`music-runtime/`、`vendor/`

- `tools/package-release.ps1`：**正式打包主脚本**（复制产物、mpv、签名、打包、校验）；另有 `stage-licenses.ps1`、`generate-page-ranges.mjs`、资源/数据生成脚本、诊断脚本。
  - `tools/release/bump-version.mjs`：版本号同步。
  - `tools/signing/`：签名脚本与策略。
  - `tools/open-source/`：开源材料导出。
  - `tools/account-activity/`：账号活动服务/查看器（运维侧工具，`service/` + `viewer/`）。
- `packaging/`：`KongdesktopSetup.iss` 及拆分的 `installer_*.iss`；`installer-languages/`；`notification-identity/`（通知身份 MSIX 模板、注册脚本）。
- `music-runtime/`：Node 侧在线音乐后端/Provider 适配器与 Folia 运行库；`backend/`、`provider/`、tests、vendor（仅内置播放器验证链路；发布默认排除 `MusicHost`）。
- `vendor/`：第三方代码与二进制来源说明，**不要直接改**；升级时保留 LICENSE / SOURCES 记录。

## 3. `kong-render/` — Rust 渲染与插件宿主

| 路径 | 作用 |
| --- | --- |
| `src/main.rs` | `KongPluginHost.exe` 入口：stdin/stdout 私有协议、握手、权限过滤、QuickJS 沙箱、调度 |
| `src/retained.rs` | 保留场景：增量树、布局缓存、命中、绘制 Op 采样 |
| `src/ffi.rs` | 暴露给 C++ 的 `kong_scene_*` C ABI |
| `src/lib.rs` | 场景/树/绘制 Op、属性、布局与合成（约 861 行） |
| `src/gpu_scene.rs` | GPU catalog 校验（uniform schema 等） |
| `src/assets.rs` | 包内图片资源校验（PNG） |
| `src/canvas.rs`、`effects.rs`、`grid.rs`、`motion.rs`、`measure.rs/.cpp` | Canvas、变换/特效、Grid、关键帧、文本测量 |
| `src/patch_wire.rs` | KGP1 二进制补丁编解码（与 C++ `widget_patch_wire.h` 对端） |
| `src/fields.rs` | **生成文件**（字段/动作表） |
| `gpu/` | 可选的 Vello/wgpu 实验设备（`KongWidgetVello`，不进默认桌面构建） |
| `Cargo.toml` / `Cargo.lock` / `build.rs` | Rust 依赖与构建（静态库 + bin） |
| `target/` | Cargo 构建缓存，已忽略 |

## 4. `kong-plugin-sdk/` — 组件 SDK 与工具链

| 路径 | 作用 |
| --- | --- |
| `cli.mjs` | CLI：`check`、`preview`、`pack`、`init`、`capture`、`import-model`、`edit`、`remix` 等（约 538 行） |
| `mcp.mjs` | 本地 MCP server，给 AI 提供组件创建/检查等工具 |
| `src/compile.mjs` | TSX 编译（esbuild IIFE）+ 静态分析：尺寸、权限、能力、GPU、settings |
| `src/index.js`、`index.d.ts`、`bridge.js` | 组件公开 API / 类型 / QuickJS 运行时桥（`widget`、`kong.*`、输入、循环、输出） |
| `src/game.js`、`scene.js`、`physics*.js`、`canvas.js`、`matrix.js` | 游戏辅助、3D 场景控制、Planck（2D）/ cannon-es（3D）、Canvas、矩阵 |
| `src/storage.js`、`theme.js`、`settings.mjs`、`sources.mjs`、`canvas.js` 等 | 持久化、主题变量、设置 schema、多文件源码导入 |
| `src/assets.mjs`、`gpu.mjs`、`gpu-graph.mjs`、`integrity.mjs`、`preview.mjs`、`dev.mjs`、`diagnostics.mjs` | 资源收集与校验、GPU 图构造、完整性、预览/捕获、热更新、诊断 |
| `src/generate.mjs` | **唯一契约生成器**：contract/fields/actions → C++ 头、Rust 表、TS 类型、文档 |
| `schema/` | `contract.json`（63 能力、7 槽位、apiVersion 2）、`fields.json`、`actions.json`、`gpu-scene.schema.json`、生成的 `fields.md` |
| `vendor/weaver/` | 极小的 React 式 reconciler / JSX runtime（MIT 类许可），会被打包进组件 |
| `tools/` | `model-import.mjs`（GLB/glTF/OBJ/FBX → gpu.json v2 模型数据）、`split-sprites.mjs`、`build-patrol-robot.mjs` |
| `examples/` | 15 个模板：`binding`、`extension`、`gallery`、`gpu-noel`、`gpu-wave`、`layered-card`、`now`、`orb`、`patrol-bot`、`pulse`、`scene`、`scroll-list`、`text-layout`、`trends`、`winter-particles` |
| `node_modules/`、`__pycache__/` | 依赖 / Python 缓存，忽略 |
| `README.md`、`README-SDK.md`、`GUIDE.md` | SDK 说明 / 组件开发教程（注意 `V2.md` 已删除；以 `GUIDE.md` 为准） |
| `build-sdk-package.py`、`test_build_sdk_package.py` | 打 SDK 独立 ZIP（含 host、预览/基准程序、`kong-skills/`） |
| `cli.test.mjs`、`mcp.test.mjs`、`src/*.test.mjs` | CLI / MCP / 编译器 / 运行时测试 |

## 5. `kong-skills/`

- `kong-widget/SKILL.md`：给编程助手使用的「用 TSX 写 Kongdesktop 组件」主 Skill。
- `third-party/canvas-design/`：静态画面/设计系统方向（含 `canvas-fonts/`）。
- `third-party/create-game-assets/`：美术方向、参考、脚本与资产生成。
- `third-party/motion-design/`：运动设计原则、模式与参考。
- `third-party/README.md`、`sources.lock.json`：第三方来源与许可。

这些目录会被打进独立 Widget SDK ZIP，供用户让 Codex 等助手制作组件。

## 6. `docs/` 与 `.github/`

`docs/`：

| 文件/目录 | 作用 |
| --- | --- |
| `codebase-overview.zh-CN.md` | 代码导读与冗余设计评估（重要，先读） |
| `refactor-review.zh-CN.md` | 五阶段重构的审阅指南 |
| `global-widget-gpu-design.md` | 通用 GPU 全局方案 |
| `native-widget-gpu-rendering-design.md` | 原生 GPU 渲染（保留树/双窗口实验）设计 |
| `widget-gpu-optimization-report.md` | GPU 优化复盘与测量 |
| `design/native-programmable-gpu-widgets.md` | 原生可编程 GPU 组件（gpuScene）设计与实现进度 |
| `design/desktop-games.md` + `design/desktop-games/`（runtime/desktop/scene/delivery） | 桌宠 / 3D / 小游戏方案 |
| `marketplace-paid-components-design.md`、`store-publication.md` | 商店、付费组件、发布 |
| `client-window.md`、`desktop-library.md`、`ui-motion.md` | 小型行为约定 |
| `design/icon-v1*`、`design/icon-v2/`、`design/abyss-bath/` | 图标方案与视觉稿（`abyss-bath` 是相关美术参考） |
| `kongdesktop-client/` | 早期客户端研究/设计（`design-system`、`discovery-ui`、`research-notes`、`user-stories`） |
| `assets/` | README / 文档截图与 GIF |

`.github/workflows/release.yml`：

- 触发：推送 `v*` tag 或手动 `workflow_dispatch`（可填 tag / `upload_r2`）。
- `build`：windows-2022 上构建客户端、安装包、ZIP、SDK、校验和。
- `publish`：发布 GitHub Release。
- `upload-r2`：可选上传 Cloudflare R2（需 Secrets/Variables 配置）。

`.agents/skills/`：仓库内给 agent 的三个设计 Skill（`canvas-design`、`create-game-assets`、`motion-design`），与 `kong-skills/third-party/` 内容同源（以实际文件为准）。

## 7. 不要手改的目录 / 生成文件

**生成或缓存目录**

- `build-artifacts/`：CMake/Cargo 构建、依赖下载、测试日志、打包输出、UI 验证截图等（已被 `.gitignore`）。
- `native-rebuild/cmake-build-debug/`：IDE/CMake 的本机调试构建缓存。
- `kong-render/target/`：Cargo 缓存。
- `dist/`：SDK ZIP 与解压副本（受版本管理，但不手改内容）。
- `kong-plugin-sdk/node_modules/`、`__pycache__/`；`native-rebuild/music-runtime/node_modules` 等。
- `native-rebuild/vendor/`、`native-rebuild/licenses/`、`kong-plugin-sdk/vendor/`、`native-rebuild/ui/vendor/`：第三方/许可/快照；只通过正规升级流程更新。

**由脚本生成的源文件**

| 生成物 | 来源 / 命令 |
| --- | --- |
| `native-rebuild/apps/shell/plugins/widget_contract.h`、`widget_fields.inc`、`widget_properties.inc`、`widget_actions.inc`、`kong-render/src/fields.rs`、`kong-plugin-sdk/src/fields.d.ts`、`kong-plugin-sdk/schema/fields.md` | `node kong-plugin-sdk/src/generate.mjs`（--check 校验） |
| `native-rebuild/core/ui/page_ranges.inc` | `node native-rebuild/tools/generate-page-ranges.mjs` |
| `core/service_endpoints.h`（构建目录下） | CMake 从 `native-rebuild/ui/service-endpoints.js` 生成 |
| `build-artifacts/.../generated/*`、UI 完整性头、`payload-manifest.txt` | CMake `StageUi.cmake` / 构建过程 |
| `dist\KongdesktopWidgetSDK-*.zip` | `cmake --build --preset windows-release --target kongdesktop-widget-sdk` |

## 8. 推荐阅读顺序（约 1~2 天）

1. 根：`README.md` → `BUILDING.md` → 本文。
2. `docs/codebase-overview.zh-CN.md` 与 `docs/refactor-review.zh-CN.md`（知道哪些地方已经被重构、哪些仍是债）。
3. 启动与组合：`native-rebuild/apps/shell/main.cpp` → `desktop_application.h` → `desktop_application.cpp` 的 `Run()` / `ConfigureServiceLifecycle()` → `desktop_service_lifecycle.*`。
4. 一个简单功能纵切：`native-rebuild/core/clock/clock_controller.*` + `apps/shell/clock_session.h` + `platform/windows/clock/*` + `ui/clock.js`。
5. 页面命令：`native-rebuild/ui/bridge.js`（命令校验、postMessage、订阅）→ `core/ui/page_bridge.cpp`（`ParsePageCommand` / `ParsePageJson`）→ `ui/page-ranges.js` 与生成表。
6. 插件：`apps/shell/plugins/widget_catalog.cpp`（从 `.kong` 到 `Package`）→ `widget_host.cpp`（线程/协议/sample）→ `kong-render/src/main.rs`（QuickJS 协议）→ `retained.rs`（布局/命中/动画）→ `platform/windows/widget_ui/widget_canvas.*`、`widget_gpu_*`。
7. 作者态：`kong-plugin-sdk/README-SDK.md` → `GUIDE.md` → `src/compile.mjs` → `src/bridge.js`；样例看 `examples/pulse`、`examples/gpu-noel`、`examples/patrol-bot`。
8. 发布：`native-rebuild/tools/package-release.ps1` → `StageUi.cmake` → `packaging/KongdesktopSetup.iss` → `.github/workflows/release.yml`。

## 9. 常见改动的落点

| 任务 | 先看 / 改这里 |
| --- | --- |
| 管理页新增一个命令 | `ui/bridge.js` → `core/ui/page_bridge.{h,cpp}` → 对应 `*_session.*` → `ui/page-ranges.js`（如数值范围）并运行生成器 → 测试 |
| 新增/修改内置桌面组件 | `core/<feature>/`、`apps/shell/<feature>_session.*`、`platform/windows/<feature>/`、`apps/shell/desktop_application.cpp` 的 `addWidget` + `ui/<feature>.js`；最后补 `CMake` 源列表与测试 |
| 调整组件包格式 / 安装 | `apps/shell/plugins/widget_catalog.cpp`、`plugin_installer.cpp`、`plugin_instance_registry.cpp`、`plugin_settings.*`；同步 `kong-plugin-sdk/src/compile.mjs`、`integrity.mjs` |
| 新增权限 / 数据字段 / 组件能力 | `kong-plugin-sdk/schema/contract.json` / `fields.json` / `actions.json`；运行 `node kong-plugin-sdk/src/generate.mjs`；核对 C++ `widget_fields.inc`、槽位权限、`kong-render` 的 `fields.rs` / `filter`、`GUIDE.md` |
| 改插件运行时 / 渲染 / 布局 | `native-rebuild/apps/shell/plugins/widget_host.cpp`、`platform/windows/widget_ui/widget_canvas.*`、`native_widget_window.*`、`widget_gpu_*`、`kong-render/src/{main,retained,ffi,effects,motion}.rs` |
| 改 GPU 场景 / 材质 | `platform/windows/widget_ui/{widget_gpu_resources,widget_gpu_scene,widget_gpu_compiler}.cpp`、`apps/gpu-compiler/main.cpp`、`kong-render/src/gpu_scene.rs`、`kong-plugin-sdk/schema/gpu-scene.schema.json`、`src/gpu.mjs` / `gpu-graph.mjs` |
| 改 3D 模型导入 | `kong-plugin-sdk/tools/model-import.mjs` → `src/scene.js` → `gpu.json` v2 → C++ `widget_gpu_resources.cpp` / `widget_gpu_scene.cpp` |
| 改温度/天气/日历等数据插件 | 对应 `core/<domain>`、`platform/windows/<domain>`、`apps/shell/<domain>_session.*`、`ui/<domain>.js` |
| 改壁纸 / 动态壁纸 | `core/wallpaper`、`apps/shell/wallpaper_session.*`、`platform/windows/wallpaper/*`、`platform/windows/mpv_process_controller.cpp`、`ui/wallpapers.js` |
| 改 UI 外观 / 首页 | `native-rebuild/ui/app.js`、`pages.js`、`design/shell.*`、`design/market.css`、对应功能 JS + `assets/` |
| 发版 / 版本号 | `native-rebuild/tools/release/bump-version.mjs`、`tools/package-release.ps1`、`packaging/`、`.github/workflows/release.yml` |

## 10. 接手第一天建议跑的检查

```powershell
# 1) 契约与生成物
node kong-plugin-sdk/src/generate.mjs --check
node native-rebuild/tests/scripts/source-boundaries-test.mjs

# 2) SDK 测试（Node 22.13+）
npm test --prefix kong-plugin-sdk

# 3) UI 测试（在 native-rebuild/ui 下）
Push-Location native-rebuild/ui
node --test tests/
Pop-Location

# 4) 原生构建与测试（在 x64 Native Tools Command Prompt for VS 2022 中）
cd native-rebuild
cmake --preset windows-release
cmake --build --preset windows-release --target KongdesktopShell KongdesktopLauncher
ctest --preset windows-release
```

注意：部分 C++/UI 测试依赖真实桌面、显卡或 Edge/WebView2 环境，在无桌面环境会失败或跳过；完整测试前先看 `BUILDING.md` 与各测试的 README / CMake 注释。当前快照只验证过 `generate.mjs --check` 与 `source-boundaries-test.mjs`。

## 11. 接手时的状态与优先级提醒

- **工作区不干净**：还有大量未提交改动，且本轮重构期间部分文档/配置在持续更新。先把现有改动核对、提交成基线，再往上叠新功能。
- **先确认构建**：当前 `build-artifacts/` 里有 12 月 21–22 日的旧产物，不能证明当前工作区可完整构建；要自己跑一遍 CMake/Cargo/SDK 生成。
- **优先级建议**：先修「文档 / 生成物不同步」与「页面协议双写」的低成本债，再考虑拆 `DesktopApplication` 或继续扩 GPU 功能；不要一开始重构渲染链路，先读 `docs/refactor-review.zh-CN.md`。
- 已经明确属于「实验 / 可选项」的目录：`kong-render/gpu/`、`ui/music-*`、`apps/music-host/`、`core/music/` 的播放器部分、`platform/windows/minimize_animation/`、`core/radial`、`notes` 等（功能仍隐藏或只在验证构建启用），不要把它们当默认运行路径。
