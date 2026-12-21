# Kongdesktop

**Windows 桌面客户端 1.0.0 · Widget SDK 1.0.0 · Windows 10 / 11 x64**

Kongdesktop 把壁纸、桌面组件、Dock 和灵动岛放在同一个工作区里。你可以直接安装本地组件，也可以用自然语言向编程助手描述想法，让它根据 Widget SDK 编写 TSX 组件，再预览并打包成 `.kong` 文件。

[皮卡丘全息卡演示](#皮卡丘全息卡演示) · [制作第一个组件](#制作第一个组件) · [从源码构建](#从源码构建) · [第三方许可](THIRD-PARTY.md)

## 皮卡丘全息卡演示

<p align="center">
  <img src="docs/assets/pika-volt.gif" width="364" alt="皮卡丘电光全息卡自动摆动，闪电与彩虹高光扫过卡面">
</p>

卡片会自动轻轻摆动。把鼠标移到卡面上，皮卡丘、闪电和金属边框会随视角错开。单击翻到卡背，再次单击回到正面。也可以用方向键调整视角，按 `Home` 恢复自动摆动。

这张卡使用 [holo-card-studio](https://github.com/EverettFish/holo-card-studio) 制作分层素材，由 Widget SDK 的原生 Canvas 实时绘制。

## 桌面功能

| 功能 | 用法 |
| --- | --- |
| 桌面组件 | 在桌面放置时钟、天气、日历、待办和倒数日，按需要调整位置、尺寸和外观。 |
| 壁纸与外观 | 切换静态和动态壁纸，调整任务栏外观。部分个性化材质需要 Windows 11 25H2 或更高版本。 |
| Dock 与启动台 | 固定常用应用、切换窗口、整理桌面图标，按显示器安排布局。 |
| 灵动岛 | 查看媒体播放状态、任务进度与通知。可选的 [Codex 通知与微信摘要](native-rebuild/core/dynamic_island/README.md) 默认关闭。 |
| 插件中心 | 安装本地插件，按桌面、Dock 或灵动岛筛选，在运行诊断中查看各实例日志。 |

## 制作第一个组件

### 1. 下载并解压 SDK

[下载 Kongdesktop Widget SDK 1.0.0（Windows x64）](dist/KongdesktopWidgetSDK-1.0.0.zip)

解压 ZIP，在 Codex 中打开解压后的 `KongdesktopWidgetSDK-1.0.0` 文件夹。看到 `cli.mjs` 和 `README-SDK.md` 就说明选对了目录。请确保电脑已安装 Node.js 22.13 或更高版本。

### 2. 在 SDK 目录里用 Codex 生成组件

**提示词可以随意写，没有固定格式。只要脑海里有画面，就可以让 Codex 把它做成桌面组件。** 你可以上传参考图，也可以只用几句话描述颜色、质感和动作。

比如，试着告诉 Codex：「做一扇像素风的小窗，窗外的天气跟着我的城市变化。白天有云飘过，入夜后屋里的灯亮起来。」

期待看到更多人用自己的美术风格诠释同一份数据。天气可以是一扇窗，网络流量也可以是一片随下载速度起伏的海。

如果想做上面那样的全息卡，可以把插画拖进 Codex 对话框，再发送下面这段话。

> 请阅读当前目录的 `README-SDK.md` 和 `kong-widget/SKILL.md`，按说明安装依赖。用我上传的图片制作一张 60 FPS 的动态全息卡。卡片自动轻轻摆动，鼠标移入时跟随指针倾斜，单击翻面。请检查布局并打包成 `.kong` 文件，完成后告诉我文件位置。

![在 SDK 目录中使用 Codex，根据上传的图片生成动态全息卡和 .kong 组件包](docs/assets/codex-create-widget.png)

> [!TIP]
> 截图中演示的是 144 FPS。为了降低 CPU 占用，目前建议使用 **60 FPS**。如果生成了两个版本，请选择 60 FPS 版。后续版本会继续优化高帧率动画的性能。

### 3. 导入组件并添加到桌面

打开 Kongdesktop，进入 **插件中心**，点击右上角的 **＋ 安装本地插件**，选择 Codex 生成的 `.kong` 文件。

![Kongdesktop 插件中心，红框标出右上角的安装本地插件按钮，每个已安装组件右侧都有添加到桌面按钮](docs/assets/plugin-center-install.png)

安装完成后，在 **已安装** 列表里找到刚导入的组件，点击右侧的 **添加到桌面**，组件就会出现在桌面上。

### 组件可以使用哪些数据？

纯视觉组件无需读取系统数据。如果想让画面随真实数据变化，在提示词里写清楚「用什么数据、让画面怎么变」即可。Widget SDK 1.0.0 提供以下 8 类数据源，读取时需要相应权限。

| 数据源 | 可用数据 | 创作灵感 |
| --- | --- | --- |
| CPU | 使用率 | 让蒸汽机随负载加速 |
| 内存 | 使用率、已用容量、总容量 | 用瓶中水位表示内存占用 |
| GPU | 使用率 | 让霓虹灯随显卡负载变亮 |
| 网络 | 实时下载、上传速度 | 用两条光带分别表现收发速度 |
| 媒体播放 | 曲名、艺人、播放状态、封面 | 用封面做唱片，暂停时停止旋转 |
| 天气 | 城市、气温、天气状况、湿度、昼夜、数据来源、更新时间和是否过期 | 让窗外的景色随天气和昼夜变化 |
| 日历 | 日期、星期 | 做一本每天翻页的手绘台历 |
| Docker | 容器总数、运行数量、容器名称、状态、镜像、端口映射和重启次数等 | 把每个容器画成港口里的一艘船 |

完整字段和权限见 [SDK 数据字段表](kong-plugin-sdk/schema/fields.md)。

**还缺你想用的数据源？** 欢迎在 [GitHub Issues 提出需求](https://github.com/AsherSu/kongdesktop/issues/new)，告诉我们想读取哪些数据、打算做什么组件。我们会及时跟进，尽快补充支持。

## 从源码构建

安装 Visual Studio 2022 的「使用 C++ 的桌面开发」工作负载、Windows SDK（含 C++/WinRT）、CMake 3.25+、Ninja、PowerShell、Node.js 22.13+ 和 Rust 的 `x86_64-pc-windows-msvc` 工具链。首次构建需要下载 WebView2 SDK 和项目依赖。

在 **x64 Native Tools Command Prompt for VS 2022** 中进入仓库根目录，执行以下命令。

```bat
chcp 65001
npm ci --prefix kong-plugin-sdk
cd native-rebuild
cmake --preset windows-release
cmake --build --preset windows-release --target KongdesktopShell KongdesktopLauncher
..\build-artifacts\native-rebuild\release\KongdesktopShell.exe
```

动态壁纸需要单独准备 mpv。账号、商店和更新服务由独立后端提供，地址见 [service-endpoints.js](native-rebuild/ui/service-endpoints.js)。完整构建、测试、安装包和独立 SDK 的生成方式见 [BUILDING.md](BUILDING.md)。

## 源码导航

| 目录 | 内容 |
| --- | --- |
| [native-rebuild](native-rebuild/) | C++ 客户端、Windows 平台集成、界面、测试和安装脚本 |
| [kong-render](kong-render/) | Rust 渲染引擎与组件宿主 |
| [kong-plugin-sdk](kong-plugin-sdk/) | 命令行工具、类型声明、组件契约与示例 |
| [kong-skills](kong-skills/) | 供编程助手使用的组件开发指南 |

## 项目来源与许可

Kongdesktop 基于 [HloongDev/Lumedesktop](https://github.com/HloongDev/Lumedesktop) 修改。

Copyright (C) 2026 Lume 作者

本程序（包括 Lume 作者自己编写的全部代码）按 **GNU Affero General Public License 第 3 版（AGPL-3.0）**
发布，全文见 [`LICENSE`](LICENSE)。第三方组件保留其原有许可，见下文。

你可以按 AGPL-3.0 的条款使用、研究、修改和再分发本程序。本程序不提供任何担保。
AGPL-3.0 第 7 条允许保留商标条款：本授权不包括使用 “Lume” 名称、标志和图标的权利。
分发修改版时，请使用你自己的名称和图标。

程序中包含的第三方组件按各自的许可使用，清单和对应义务见 [`THIRD-PARTY.md`](THIRD-PARTY.md)，
许可原文随代码放在对应目录里（`licenses/`、`*/licenses/`、`*NOTICE*`、`*SOURCES*`）。主要包括：

- Folia Major（AGPL-3.0）：音乐界面的可视化、歌词特效、背景与材质，以及在线音乐协议。
- Mineradio（GPL-3.0）：星河粒子特效（经 Folia 移植）。
- TranslucentTB 2026.1（GPL-3.0）：Windows 11 任务栏核心，源码与 Lume 补丁见
  `native-rebuild/vendor/taskbar-runtime/2026.1/`。
- 以及 Three.js、PixiJS、React、Tiptap、KaTeX、lunar-javascript、OpenCC、nlohmann/json 等宽松许可的库。

不在本仓库里的部分：

- **服务端**（账号、壁纸目录与下载、更新信息）不随客户端分发，不在本源码范围内。客户端连接这些
  服务的地址写在源码里，你可以改成自己的服务。
- **壁纸播放器 mpv**：安装包里的 `wallpaper-runtime/mpv.exe` 是第三方预编译程序（独立进程运行），
  见 `THIRD-PARTY.md` 的 mpv 一节；Kongdesktop 自己写的 mpv 插件 `kongdesktop-mpv-stream.dll` 的源码在
  `native-rebuild/platform/windows/wallpaper/kongdesktop_mpv_stream.cpp`。

## 免责声明

- 本仓库源代码仅供学习、研究与技术交流使用。
- 在线音乐功能仅在用户以**本人的第三方音乐平台账号**登录后，于该账号已有的权限范围内播放内容、读取歌单与歌词，
  仅供个人学习、欣赏使用，不涉及任何商业用途，Kongdesktop 亦不以该功能谋取商业利益。
  本项目与相关平台不存在任何合作、授权或从属关系，相关名称与商标归其各自所有者所有。
- 本项目**不提供、也不接受**任何破解、解锁会员、绕过付费、下载或导出受保护内容的功能或代码贡献。
  歌曲、歌词、封面等内容的著作权归其权利人所有。
- 使用第三方服务须遵守该平台的用户协议。因使用本项目导致的账号限制、封禁或其他后果，由使用者自行承担。
- 请勿将本项目用于任何违反法律法规或侵害他人合法权益的用途。基于本项目的修改版本及其使用，由修改者和使用者自行负责。
- 如权利人认为本项目的内容侵犯了其合法权益，请通过 GitHub Issues 联系，我们会在核实后及时处理。
- 本程序按“现状”提供，不提供任何明示或默示的担保，详见 `LICENSE` 第 15、16 条。
