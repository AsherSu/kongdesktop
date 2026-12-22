# Kongdesktop 五阶段重构审阅指南

基线为 `4e9098f`，分支为 `codex/desktop-refactor`。每个阶段都有独立提交。可以先从时钟的 `137%` 缩放请求读起，再看真正的配置恢复和插件生命周期。

## 1. 分层与测试基线 · `4aa5ca8`

- [编译协议](../native-rebuild/core/gpu/compiler_protocol.h) 只定义跨进程数据布局。将它移入 core 后，平台代码无须反向包含应用层头文件，编译进程和调用方仍使用同一结构。
- [依赖检查](../native-rebuild/tests/scripts/source-boundaries-test.mjs) 只在模板存在时认可 `core/service_endpoints.h` 这一项生成文件。新增其他缺失头文件仍会报错。
- 协议测试修正布局码位数、选择框字符串类型和 Dock 控件映射。时钟最小值以现有实现的 `40` 为准，音乐首页断言核对实际歌单数量与内容。`6718ddc` 补充修复了 DOM 测试的依赖解析、资源地址与过期断言。

## 2. 命令范围与文件事务 · `b95dd21`

**跟一次缩放操作**。从 [clock.js](../native-rebuild/ui/clock.js) 的滑块开始，页面调用 [bridge.js](../native-rebuild/ui/bridge.js) 进行参数校验。页面读取 [page-ranges.js](../native-rebuild/ui/page-ranges.js)，原生解析器读取从它生成的 [page_ranges.inc](../native-rebuild/core/ui/page_ranges.inc)。`137` 属于允许的输入，随后 [ClockActionForPage](../native-rebuild/core/ui/clock_page_state.cpp#L27) 把它换算成保存值 `140`。

37 条普通整数命令已迁移。布局码、快捷键和带字符串类型的样式选择等仍有专项校验。调整范围时还应检查 `PageCommand` 的 First/Last 枚举区间以及业务限制。

```powershell
node native-rebuild/tools/generate-page-ranges.mjs
node native-rebuild/tools/generate-page-ranges.mjs --check
```

**跟一次故障恢复**。从 [天气配置](../native-rebuild/core/weather/weather_preferences.cpp#L41) 跳到 [PreferenceFiles](../native-rebuild/core/widget/preference_files.h)，观察读取失败与解码失败的不同处理。读不到原件时拒绝覆盖，读到但内容损坏时尝试隔离，只有有效旧版本才会成为备份。频谱与天气仍使用 8192 字节读取上限。查看 [故障测试](../native-rebuild/tests/unit/weather_preferences_test.cpp) 中的 `failTarget` 可复现重命名失败。

## 3. 发布资源与旧入口 · `7d17c0e`

[StageUi.cmake](../native-rebuild/cmake/StageUi.cmake) 在生成完整性清单前筛选资源。默认 UI 从 756 个文件、30.15 MiB 降到 434 个文件、13.15 MiB。这里按单份未压缩文件计量，未测量安装程序压缩率。`ui-recovery` 仍由相同清单生成。桌面媒体控件及外部播放器交互保留。

- `KONGDESKTOP_PLAYER_ASSETS=ON` 可恢复内置播放器验证资源。切回 `OFF` 后重新生成清单会清理旧文件。已在同一临时目录验证 ON → OFF。配置方法见 [BUILDING.md](../BUILDING.md)。
- 音乐命令与状态归一化集中到 [music-runtime-state.js](../native-rebuild/ui/music-runtime-state.js)。协议允许七种音质，界面继续按各平台能力提供选项。
- [Launcher](../native-rebuild/apps/launcher/main.cpp) 保留原文件名并转发给同目录 Shell。缺少 Shell 时返回失败。旧原生首页和消息路由只在各自测试目标编译。

## 4. 组件注册与 Shell · `3a5bbea`

在 [ConfigureServiceLifecycle](../native-rebuild/apps/shell/desktop_application.cpp#L1034) 搜索 `addWidget`。九类多实例组件通过这一个入口接入生命周期、状态发布与命令处理。[WidgetPages](../native-rebuild/apps/shell/widget_pages.h) 只借用 Session，实例选择和暂停语义仍由 [WidgetInstances](../native-rebuild/apps/shell/widget_instances.h) 管理。命令命中后先发布状态，再执行日历提醒或天气联动。

审阅时注意，初始快照和普通组件的处理顺序现在采用注册顺序，天气快照先于今日待办。生命周期的恢复顺序与关停优先级保留。颜色选择器、今日待办及整理器等特殊命令仍由 Shell 显式处理。

[PluginOptions](../native-rebuild/apps/shell/plugins/plugin_options.cpp) 负责日志、清单及配置请求。Shell 保留窗口、验证模式和管理操作的进入条件。测试针对当前菜单位置与颜色选择器入口更新，天气测试通过页面协议启用，再从实际界面完成地区与样式操作。该场景不覆盖从目录点击开关的完整路径。

## 5. 插件公共能力 · `3f81307`

[实例描述](../native-rebuild/apps/shell/plugins/instance_description.h) 统一回复结构、实例信息和基础渲染统计。桌面容器追加 GPU 与命中统计，嵌入容器负责溢出与主题。`displayedFrames` 无法观测时保持 `null`。

[CopySettings](../native-rebuild/apps/shell/plugins/plugin_instance_registry.cpp) 从已保存值复制，不复制临时预览与脚本状态。窗口创建、索引提交和失败回滚仍由各自容器负责。容器测试默认寻找 `kong-plugins`，也支持用 `KONG_PLUGIN_EXAMPLES` 指定示例根目录。本次从本机另一份 Kongdesktop 源码复制了九个示例到临时目录，由当前 SDK 编译，未把外部示例加入仓库。

## 复查方式

本次 Windows Release 构建成功。下列 21 个前端测试文件共 270 项通过，所选 CTest 共 20 项通过。另在独立目录验证了真实 WebView2 在脚本损坏后从恢复副本启动、完成握手并关闭。

在仓库根目录查看单次改动或完整差异。基线中没有本次新增的代码注释和测试。

```powershell
git log --reverse --oneline 4e9098f..HEAD
git show b95dd21 -- native-rebuild/core/widget native-rebuild/core/weather
git diff 4e9098f..HEAD -- native-rebuild/apps/shell
node native-rebuild/tests/scripts/source-boundaries-test.mjs
node kong-plugin-sdk/src/generate.mjs --check
```

本轮前端测试按以下方式选择。运行前需准备 `jsdom@26.1.0`，仓库的 `native-rebuild/tests/scripts/test-ui.ps1` 支持用 `-Install` 安装。

```powershell
$env:KONGDESKTOP_JSDOM_PATH = (Resolve-Path 'build-artifacts/ui-test-deps/node_modules/jsdom/lib/api.js').Path
$suites = Get-ChildItem native-rebuild/ui/tests -File | Where-Object {
    $_.Name -match '^(native-.*|.*bridge|dock|widget-plugins|music-audio-quality|music-entry|music-view|music|motif-score|page-bridge-protocol)\.test\.js$' -and $_.Name -notmatch 'browser'
}
node --test $suites.FullName
```

本轮原生测试适用于 Windows Release 构建，在已构建相应测试目标、已准备九个插件示例的情况下执行。未进行安装升级、签名、发布或全量测试。

```powershell
ctest --test-dir build-artifacts/native-rebuild/release -R '^kongdesktop-(native-smoke|(message-router|native-home-window|home-screen-model|weather-preferences|widget-preferences|page_bridge|spectrum-session|desktop-application|desktop-service-lifecycle|widget-instances|desktop-weather|launcher-forward|page-ranges|source-boundaries|widget-plugin|plugin-containers|widget-canvas|widget-gpu|ui-integrity)-test)$' --output-on-failure
```
