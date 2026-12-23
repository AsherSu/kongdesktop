# Kongdesktop 代码导读与冗余设计评估

基于 `main` 的 `4e9098f` 和当前工作区。本文按维护成本、发布体积和改动风险评估冗余。检查覆盖构建、启动、页面通信、组件、壁纸、插件和发布流程。未逐行审计所有业务，也未把构建缓存、第三方库和 SDK 示例当作重复实现。

**建议先让协议测试准确反映产品行为，再合并配置存储逻辑。** 如果目标是减少安装体积，先核查内置播放器退出常规发布后仍被打包的可视化资源。Shell 可以逐步拆分，现有的进程边界和组件容器值得保留。

## 一、程序怎样运行

用户看到的管理窗口和桌面上持续运行的组件有独立的生命周期。关闭管理窗口会释放相应的 WebView，Shell 仍可通过托盘和原生消息循环维护桌面。理解这一点有助于判断状态、定时器和资源应该由谁持有。

```mermaid
flowchart TD
  UI["管理页 · WebView2 / JavaScript"] <-->|"命令与状态"| S["KongdesktopShell · C++"]
  S --> N["内置组件、壁纸、Dock、灵动岛的 Session"]
  N --> C["core · 业务规则与持久化"]
  N --> W["platform/windows · 窗口、绘制与系统接口"]
  W --> M["mpv · 动态壁纸"]
  SDK["Widget SDK · TSX 编译与打包"] --> P[".kong 文件"]
  P --> I["安装、目录与权限"]
  S --> I
  I --> D["桌面窗口 / 嵌入槽位 / 性能组件"]
  D --> H["WidgetHost · C++"]
  H <-->|"管道"| J["KongPluginHost · Rust / QuickJS"]
  H --> R["kong_render · Rust 静态库"]
  H --> W
```

图中插件路径以可执行脚本的组件为例，主题包和旧格式的处理有所不同。

| 想理解的问题 | 建议阅读入口 | 关注点 |
| --- | --- | --- |
| 启动与退出由谁负责 | [main.cpp](../native-rebuild/apps/shell/main.cpp) → [desktop_application.cpp](../native-rebuild/apps/shell/desktop_application.cpp#L1901) → [desktop_service_lifecycle.cpp](../native-rebuild/apps/shell/desktop_service_lifecycle.cpp) | 单实例、数据目录、服务恢复、托盘、退出顺序 |
| 设置页怎样控制系统 | [app.js](../native-rebuild/ui/app.js#L88) → [bridge.js](../native-rebuild/ui/bridge.js#L740) → [webview_page_window.cpp](../native-rebuild/platform/windows/webview_page_window.cpp#L614) | 发送命令、接收并转发 WebView 消息、把 JSON 状态发回页面 |
| 怎样管理内置组件 | [widget_instances.h](../native-rebuild/apps/shell/widget_instances.h) → [clock_session.h](../native-rebuild/apps/shell/clock_session.h#L44) → [clock_controller.cpp](../native-rebuild/core/clock/clock_controller.cpp) | 选择实例、恢复偏好、处理菜单和页面动作 |
| 怎样切换壁纸 | [wallpaper_page_protocol.cpp](../native-rebuild/core/ui/wallpaper_page_protocol.cpp) → [wallpaper_session.cpp](../native-rebuild/apps/shell/wallpaper_session.cpp#L970) → [mpv_process_controller.cpp](../native-rebuild/platform/windows/mpv_process_controller.cpp) | 目标显示器、覆盖过期请求、动态壁纸播放器的复用 |
| 怎样制作插件 | [cli.mjs](../kong-plugin-sdk/cli.mjs#L88) → [compile.mjs](../kong-plugin-sdk/src/compile.mjs#L115) → [generate.mjs](../kong-plugin-sdk/src/generate.mjs) | CLI 调用编译器打包。生成器另行维护跨语言的字段、动作等契约 |
| 怎样运行插件 | [plugin_installer.cpp](../native-rebuild/apps/shell/plugins/plugin_installer.cpp) → [widget_catalog.h](../native-rebuild/apps/shell/plugins/widget_catalog.h) → [widget_host.cpp](../native-rebuild/apps/shell/plugins/widget_host.cpp#L218) → [main.rs](../kong-render/src/main.rs#L190) | 权限、槽位、协议协商、脚本执行、渲染数据 |
| 哪些内容进入发布包 | [CMakeLists.txt](../native-rebuild/CMakeLists.txt#L36) → [StageUi.cmake](../native-rebuild/cmake/StageUi.cmake#L29) → [package-release.ps1](../native-rebuild/tools/package-release.ps1#L117) | 编译目标、UI 清单、安装与恢复副本 |

`kong-skills/kong-widget` 提供组件制作指引。普通用户安装已打包组件时，客户端直接使用自己的运行时。

### 跟一次实际请求

把时钟缩放滑块拖到 `137%`，页面发送 `v1|clock|scale|137`。[原生解析器](../native-rebuild/core/ui/page_bridge.cpp#L102)接受 40 至 300，Shell 把命令交给选中的时钟实例。[ClockActionForPage](../native-rebuild/core/ui/clock_page_state.cpp#L27) 将数值取整至 `140%`，控制器应用并返回实际状态。这个例子解释了为什么输入可以按 1% 变化，保存的状态却要满足 10% 的步长。合并协议定义时应分别表达输入和持久化约束。

## 二、哪些设计值得精简

### 1. 页面、宿主与测试反复定义同一条命令

[bridge.js](../native-rebuild/ui/bridge.js#L820)、[page_bridge.cpp](../native-rebuild/core/ui/page_bridge.cpp#L94)、设置控件和[协议测试](../native-rebuild/ui/tests/page-bridge-protocol.test.js#L28)分别维护命令名、参数类型、范围或映射。测试还用正则解析 C++ 源码，再用 JS 模拟宿主，形成了第三套判断逻辑。

本次看到的具体差异有三处。

- 灵动岛布局码可达 `11032`，测试模拟器只识别最多四位数。实际原生解析器允许最多七位数字，并进一步调用布局解码器。
- Dock 动画时长在页面和宿主均为 50 至 2000 毫秒，测试自己的 `dockKey` 表缺少这个控件。
- 番茄钟和倒数日样式从选择框传入字符串，范围测试直接传入数字。

建议先在测试中消除上述偏差。随后仿照 SDK 的 `schema` 和 `generate.mjs`，从时钟与 Dock 提取第一批命令定义，生成两端的常量和边界样例。复杂的布局解码、快捷键规则继续由各端校验。另保留少量人工编写的异常输入和历史协议样例，避免生成器的同一个错误同时污染实现和测试。

### 2. 天气和频谱的配置读写重复

[天气](../native-rebuild/core/weather/weather_preferences.cpp#L40)和[频谱](../native-rebuild/core/spectrum/spectrum.cpp#L95)的 `Load` 与 `Save` 使用相同的 8192 字节限制、主文件读取、`.bak` 恢复、`.corrupt` 隔离、临时写入和失败清理流程。[通用组件配置](../native-rebuild/core/widget/widget_preferences_store.cpp#L3)也有相似逻辑，但默认值和读取方式不同。

建议复用现有的 [IFileStore](../native-rebuild/core/settings/file_store.h)，将读取、备份、替换和清理抽成共享函数。业务模块保留编解码、默认值、容量限制及历史格式。先迁移天气和频谱，验证主文件缺失、备份有效、两份都损坏、写入失败、最终重命名失败五类场景。保持文件名与恢复结果不变。

### 3. 已退出普通发布的内置播放器仍影响资源清单

[BuiltInMusicEnabled](../native-rebuild/apps/shell/desktop_application.cpp#L169) 要求两个验证开关同时打开，发布脚本[排除 MusicHost](../native-rebuild/tools/package-release.ps1#L85)。[外部播放器的桌面控制](../native-rebuild/apps/shell/desktop_application.cpp#L947)仍在工作，管理页也在使用 `music-desktop.js`。

用当前源码在空目录执行 `StageUi.cmake` 得到以下数据。

| 单份 UI 清单 | 文件数 | 未压缩大小 |
| --- | ---: | ---: |
| 全部 UI | 756 | 30.15 MiB |
| 其中 `music-visualizers/` | 288 | 16.54 MiB |

可视化资源约占单份 UI 的 **54.9%**。发布脚本同时生成 `ui` 和 `ui-recovery`，两份可视化文件合计约 33.07 MiB。这是待核查的磁盘占用上限，实际可节省体积取决于引用关系与压缩方式。

从管理页、控制中心、便签和待办编辑器四个 HTML 入口追踪字面量 JS、CSS 引用，未到达 `music-visualizers/`。这个检查无法覆盖动态拼接、原生加载及其他独立入口。建议先在验证构建中记录资源访问，将确认只用于内置播放器的内容移到可选清单。同步检查恢复副本、完整性校验、第三方声明、升级和外部媒体控制。

另外，[music.js](../native-rebuild/ui/music.js#L120) 与 [music-runtime-state.js](../native-rebuild/ui/music-runtime-state.js#L63) 都在实现状态归一化和命令构造。直接调用时，`sky`、`jyeffect`、`jymaster` 在前者返回 `null`，后者生成命令。若保留验证版播放器，建议共享命令构造，分别定义协议支持的音质和各平台展示的选项。尚无证据说明该差异影响普通版用户。

### 4. 空启动器和未接入主流程的旧实现

[RunLauncher](../native-rebuild/apps/launcher/main.cpp#L4) 忽略所有参数并返回 0。[安装脚本](../native-rebuild/packaging/KongdesktopSetup.iss#L170)的快捷方式和安装后启动都指向 Shell。但 CI、签名、安装、关闭进程清单和冒烟测试仍需处理 Launcher。

先确认旧快捷方式、外部脚本是否依赖该文件名。有兼容需求就明确转发到 Shell 并测试启动行为，否则一次性移除对应构建和发布条目。只删 `main.cpp` 会让其他步骤失败。

[MessageRouter](../native-rebuild/core/bridge/message_router.cpp) 和 [NativeHomeWindow](../native-rebuild/platform/windows/native_home_window.cpp) 仍列入构建，在本次检索范围内只找到定义、内部引用和测试，未找到常规 Shell 的直接调用。建议先移入独立测试目标并验证构建。静态库中的对象可能不会进入最终二进制，因此这项工作的主要收益是降低维护和阅读成本。

### 5. 同一个组件要在 Shell 中接入多次

[desktop_application.cpp](../native-rebuild/apps/shell/desktop_application.cpp) 有 2,015 行。新增内置组件通常需要分别修改构造、[生命周期注册](../native-rebuild/apps/shell/desktop_application.cpp#L1089)、[初始状态发送](../native-rebuild/apps/shell/desktop_application.cpp#L1501)和[命令分发](../native-rebuild/apps/shell/desktop_application.cpp#L1647)。漏掉其中一处，可能出现组件已恢复但设置页看不到状态。

优先抽出插件管理请求和普通组件的状态发布。沿用已有 `DesktopServiceLifecycle`，保留启动顺序、关停优先级和失败重试。天气更新要同时刷新日历与灵动岛，日历变更会影响提醒外观，这类副作用应有明确的处理函数及回归测试。

### 6. 两类插件容器重复拼装部分状态

[DesktopWidgets](../native-rebuild/apps/shell/plugins/desktop_widgets.cpp#L292) 和 [EmbeddedWidgets](../native-rebuild/apps/shell/plugins/embedded_widget_host.cpp#L267) 已共享 [PluginInstanceRegistry](../native-rebuild/apps/shell/plugins/plugin_instance_registry.h)。两边仍重复组装实例标识、名称、启用状态、渲染路径、回退原因和部分统计字段。

建议只提取相同字段的序列化和配置复制流程。桌面窗口需要命中测试与 GPU 统计，嵌入组件要遵守槽位容量、主题和溢出规则。保留各自的可见性、启动失败处理和回滚顺序。内置组件的暂停与恢复也有不同的持久化语义。

## 三、验证结果与实施顺序

| 检查 | 结果 | 解释 |
| --- | --- | --- |
| SDK `generate.mjs --check` | 通过 | 本次检查的生成文件与定义一致 |
| 原生源码分层脚本 | 未通过 | 扫描 761 个文件、1,601 条引用，未发现包含环。发现 1 条反向依赖和 6 处同一生成头文件的未解析引用 |
| 7 个 UI 测试文件 | 43 项中 37 项通过，6 项失败 | 3 项页面协议，1 项时钟下限，2 项音乐首页展示 |
| 临时调整协议测试输入与模拟器 | 7 项协议测试均通过 | 仅在内存中调整位数、Dock 映射与样式输入类型，未改仓库测试 |
| 灵动岛实际编解码交叉验证 | 11,034 个输入，3,620 个有效，0 个差异 | 用临时 C++ 程序调用原生头文件，与 JS 比对 0 至 11033 的解码、编码回写及发送判断，未启动完整 Shell |

原生分层有一处值得单独修复。[widget_gpu_compiler.cpp](../native-rebuild/platform/windows/widget_ui/widget_gpu_compiler.cpp#L2) 从 `platform` 引用了 `apps/gpu-compiler/protocol.h`。可把两端共用的 `Program` 和 `Batch` 移到 `core` 下独立的协议头，保持二进制布局不变。其余六处都指向 CMake [生成的端点头文件](../native-rebuild/CMakeLists.txt#L18)，应让检查脚本识别这一个生成目标，继续报告其他缺失引用。

时钟测试仍预期拒绝 `49`，当前控件和宿主下限都是 `40`。音乐首页的两个断言分别要求突出卡片样式和“今日为你推荐”文案，当前页面使用普通卡片和“为你推荐”。这些差异需要依据产品预期判定，不能单凭断言失败推断线上故障。

**推荐实施顺序**

1. 恢复协议测试和分层检查的可信度，单独确认时钟与音乐展示预期。
2. 用天气、频谱两个模块验证共享配置存储，保持既有用户数据格式。
3. 分别核查 Launcher 兼容需求和播放器资源的发布范围，验证常规安装、升级和 UI 恢复。
4. 按功能逐步拆分 Shell，先处理插件请求，再统一公共状态字段。保留独立脚本宿主、渲染回退、权限校验和恢复副本。

### 复查命令

从仓库根目录运行下列命令可重跑原始检查。它们不包含内存中的试验性调整和临时编解码对比程序。本次未执行完整 Windows 发布构建、安装升级或全量交互测试。

```powershell
node kong-plugin-sdk/src/generate.mjs --check
node native-rebuild/tests/scripts/source-boundaries-test.mjs
Push-Location native-rebuild/ui
node --test tests/native-clock.test.js tests/page-bridge-protocol.test.js tests/music.test.js tests/music-entry.test.js tests/motif-score.test.js tests/widget-plugins.test.js tests/music-audio-quality.test.js
Pop-Location
```
