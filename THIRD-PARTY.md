# 第三方组件

Kongdesktop 自有代码和素材按 PolyForm Noncommercial License 1.0.0 发布（见 `LICENSE`），仅允许非商业目的使用。其中包含的第三方组件按各自许可使用，
许可原文和来源记录随代码放在对应目录（`licenses/`、`*/licenses/`、`*NOTICE*`、`*SOURCES*`、`manifest.json`）。

## 安装包里的许可文件

下表列出安装包和便携版中的声明位置。后续章节也列出了开发工具和可选组件。文中的 `ui/`、`vendor/` 和 `platform/` 源码路径均相对 `native-rebuild/`。

| 内容 | 发布目录中的位置 |
|---|---|
| 客户端和共用组件界面 | `LICENSE`、`WidgetUI-LICENSE.txt`、`WidgetUI-SOURCES.md` |
| 农历、黄历、简繁转换、JSON、FLAC、时钟字体、mpv 接口 | `licenses/` 中各组件的许可和来源文件 |
| 桌面组件宿主和 Weaver | `licenses/THIRD-PARTY-NOTICES.txt`、`licenses/weaver/` |
| 音乐和壁纸 | `licenses/music-online/`、`licenses/wallpaper-runtime/`、`wallpaper-runtime/VALIDATION-ONLY.txt` |
| 界面资源和笔记编辑器 | `ui/assets/sources/`、`ui/assets/music/lucide-LICENSE.txt`、`ui/vendor/notes-editor/`、`ui/vendor/notes-math/`、`ui/music-provider-qr/` |
| 任务栏、玻璃材质、最小化动画、WebView2 | `taskbar-runtime/`、`KongdesktopGlass.NOTICE`、`KongdesktopMinimize.NOTICE.md`、`WebView2-LICENSE.txt`、`WebView2-NOTICE.txt` |

## 桌面组件运行时和开发工具

- [Weaver SDK](kong-plugin-sdk/vendor/weaver/README.md) 取自 unmde/weaver 的 `efa98fc13249add8f018dc7b226d549eafe71204`，按 [Apache-2.0](kong-plugin-sdk/vendor/weaver/LICENSE) 使用。Kongdesktop 修改了组件调度、属性、事件和绘制桥接。生成的本地组件包包含来源与许可文本。
- [Rust 运行时](kong-render/Cargo.toml) 使用 rquickjs 和 QuickJS-NG、Taffy、keyframe（MIT），Serde 与 serde_json（MIT 或 Apache-2.0）。完整依赖见 [Cargo.lock](kong-render/Cargo.lock)。
- [Node 开发工具](kong-plugin-sdk/package-lock.json) 使用 esbuild 和 pngjs（MIT）、TypeScript（Apache-2.0）。仅在构建、检查或截图时使用。
- 离线模型转换使用 Three.js 0.180.0（MIT）和 jpeg-js 0.4.4（BSD-3-Clause）。组件物理引擎使用 planck 1.4.2 和 cannon-es 0.20.0（MIT），SDK 另锁定配套依赖 stage-js 1.0.1（MIT）。
- PNG 解码使用 png 0.18.0、base64 0.22.1（MIT 或 Apache-2.0）及锁定的压缩、校验依赖。版本、来源及许可原文见 [Rust 依赖许可](kong-render/THIRD-PARTY-NOTICES.txt)。
- 本地 MCP 使用 @modelcontextprotocol/sdk 1.32.3 与 Zod 4.6.7（MIT）。锁定依赖、可选平台包及已安装依赖许可原文见 [Node 依赖许可](kong-plugin-sdk/THIRD-PARTY-NOTICES.txt)。MCP 仅运行在开发期，通过 stdio 连接。
- [画廊 PNG](kong-plugin-sdk/examples/gallery/assets/) 为本项目程序生成的原创示例图，随项目许可发布。

## 著佐权（copyleft）组件

| 项目 | 许可 | 位置 | 说明 |
|---|---|---|---|
| Folia Major（chthollyphile/folia-major） | AGPL-3.0 | `native-rebuild/ui/music-visualizers/`、`ui/music-effects/reference/`、`ui/music-background/`、`ui/music-material/`；在线音乐协议 `platform/windows/music_online_provider.cpp`、`platform/windows/music_providers/` | 原始源码保存在各目录的 `source/` 下，`manifest.json` 记录哈希；Lume 的改动见各目录 `README.md`/`SOURCES.md` |
| Folia 在线音乐适配器 | AGPL-3.0 | `native-rebuild/music-runtime/vendor/folia/` | 四个平台适配器源码及上游信息见 `music-runtime/vendor/SOURCES.md`，宿主适配位于 `music-runtime/provider/` |
| Mineradio（XxHuberrr/Mineradio） | GPL-3.0 | 星河粒子着色器与几何：`ui/music-effects/reference/`、`ui/music-visualizers/vendor/` | 经 Folia 移植 |
| TranslucentTB 2026.2 | GPL-3.0 | `native-rebuild/vendor/taskbar-runtime/2026.1/` | Windows 11 任务栏核心，独立进程。上游源码提交 `d4636e439865df0a1a1419db408e055740ce5c74`，保留 2026.1 便携版资源，Lume 补丁 `lume-taskbar-core.patch`，详见同目录 `NOTICE.md` |
| mpv（含 FFmpeg、libplacebo） | GPL-2.0+ / LGPL | `native-rebuild/vendor/wallpaper-runtime/windows-x64.zip` | 独立壁纸播放器。mpv v0.41.0-724-g71ebd0840，FFmpeg N-124864-gf8af47b64，libplacebo v7.365.0。上游链接、随附 Microsoft 编译器 DLL 的版本及待核对事项见包内 `wallpaper-runtime/VALIDATION-ONLY.txt`。 |
| 组件菜单、颜色选择器、位置编辑器 | 随附 GPL 第 2 版文本 | `native-rebuild/platform/windows/widget_ui/` | 来源见同目录 `SOURCES.md` |

## 宽松许可组件

| 项目 | 许可 | 位置 |
|---|---|---|
| Three.js | MIT | `ui/music-visualizers/vendor/`、`motif-vendor/` |
| PixiJS 及依赖（@pixi/colord、earcut、eventemitter3、ismobilejs、parse-svg-path、tiny-lru、@xmldom/xmldom） | MIT / ISC / BSD-3 | `ui/music-visualizers/lumiere/`、`reference*/` |
| React、react-dom、scheduler、use-sync-external-store、@react-three/fiber、its-fine、suspend-react、react-use-measure、zustand | MIT | `ui/music-visualizers/reference*/` |
| framer-motion、motion-dom、motion-utils、@chenglou/pretext | MIT | `ui/music-visualizers/` |
| tailwindcss、@tailwindcss/oxide、postcss、@babel/parser | MIT | `ui/music-visualizers/reference/` |
| esbuild | MIT | 构建工具 |
| lucide / lucide-react、Feather | ISC / MIT | 界面图标 |
| qrcode 1.5.4、dijkstrajs 1.0.3 | MIT | `ui/music-provider-qr/` |
| Tiptap 3.31.4、ProseMirror、marked、linkifyjs、orderedmap、rope-sequence、w3c-keyname、commander | MIT | `ui/vendor/notes-editor/` |
| KaTeX 0.19.0 | MIT | `ui/vendor/notes-math/` |
| lunar-javascript 1.7.7 | MIT | 农历与黄历数据 |
| OpenCC 数据、opencc-js 1.4.2 | Apache-2.0 / MIT | 简繁转换 |
| nlohmann/json 3.9.1 | MIT | `vendor/nlohmann/` |
| @neteasecloudmusicapienhanced/api 4.41.1 | MIT | 网易云 xeapi 原生移植：`platform/windows/music_providers/netease_playback.cpp`；来源及原许可见同目录 `FOLIA-PLAYBACK-SOURCES.md`、`NETEASE-API-LICENSE.txt` |
| miniz 3.0.2 | MIT | `vendor/miniz/`；仅使用有界 inflate 解压，来源与许可见 `SOURCES.md`、`LICENSE` |
| dr_flac 0.13.3 | 选用 MIT-0 | `vendor/dr-flac/` |
| ybouane/liquidglass、iyinchao/liquid-glass-studio | MIT | 材质 `platform/windows/material/` |
| Kyant0/AndroidLiquidGlass | Apache-2.0 | 组件曲面透镜着色器，移植改动见 `platform/windows/material/KongdesktopGlass.NOTICE` |
| mpv 客户端 API 2.6 | ISC | `vendor/mpv-include/mpv/` 下的 `client.h`、`stream_cb.h`，声明见 `native-rebuild/licenses/mpv-client-ISC.txt`。播放器本体见上表 |
| macos-minimize-animation（Windhawk 模组） | MIT | 最小化动画 `platform/windows/minimize_animation/` |

## 地点数据、图标、字体与皮肤资源

| 资源 | 许可 |
|---|---|
| GeoNames Gazetteer 天气地点数据（2026-12-06 快照） | CC BY 4.0，署名、筛选及地名转换说明见 `ui/assets/sources/GeoNames-China-weather-locations.md` |
| Font Awesome Free 7.1.0 图标 | CC BY 4.0，署名见 `ui/assets/sources/` |
| Allura 1.004、Quicksand-Bold 1.002 | SIL OFL 1.1，字体内嵌版权及保留名称见 `native-rebuild/licenses/clock-fonts-OFL.txt` |
| Futurist Fixed-width | `ui/assets/fonts/Futurist Fixed-width.ttf` 的版权字段明确写有 “Redistribution strictly prohibited.”。Inside Dream 时钟使用此文件，公开分发前需确认另有授权或更换字体 |
| QQ 和微信图标、下班提醒角色图片和音频、VIP 徽章 | 仓库中未确认独立再分发授权。来源见 `ui/assets/notifications/SOURCES.md` 和 `ui/assets/sources/settings-account-icons.md` |
| 字体 GeosansLight、Ruthligos、Anurati；时钟皮肤 Welfare、Mond、Inside Dream 的布局 | 归原作者所有，来源见 `ui/assets/sources/`；不在本项目自有许可范围内，再分发前请自行确认其许可 |

## 微软组件

| 组件 | 条件 |
|---|---|
| WebView2 SDK（构建时从 nuget.org 下载） | Microsoft WebView2 SDK 许可 |
| Visual C++ 运行库（`vendor/taskbar-runtime/`） | Visual C++ 可再分发组件许可，见 `MSVC-RUNTIME-LICENSE.docx` |
| Microsoft.VCLibs.140.00 与 Microsoft.UI.Xaml.2.8 框架（`vendor/taskbar-runtime/2026.1/*/frameworks/`） | 微软原始签名 AppX，按当前用户补齐任务栏启动依赖；来源和哈希见 `FRAMEWORKS-SOURCES.md`，WinUI 许可见 `WINUI-LICENSE.txt` |

## 可选的 Windows 组件渲染器

`KongWidgetVello` 目标单独构建 `kong_widget_vello.dll`。其独立锁文件包含 Vello 0.5.0、wgpu 24.0.5 和 pollster 0.4.0（MIT 或 Apache-2.0）。依赖及许可原文见 [GPU 依赖声明](kong-render/gpu/NOTICES.md)。
