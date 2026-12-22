# Kongdesktop

## 一句话定制私人桌面组件

Kongdesktop 是面向 **Windows 10 / 11 x64** 的桌面美化工具，把壁纸、桌面组件、Dock 和灵动岛放在同一个工作区。向 Codex 等编程助手描述一个想法，或上传一张参考图，让它使用 统一插件 SDK 生成可安装的 `.kong` 组件。

**[下载客户端](https://github.com/AsherSu/kongdesktop/releases/tag/v1.0.2)** · **[获取 统一插件 SDK](https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/KongdesktopWidgetSDK-1.0.0.zip)** · **[下载示例组件](https://github.com/AsherSu/kongdesktop-plugins)** · **[官网源码与插件指南](https://github.com/AsherSu/kongdesktop-website)**

[快速开始](#快速开始) · [真实组件示例](#真实组件示例) · [自然语言创建组件](#自然语言创建组件) · [数据来源与权限](#数据来源与权限) · [桌面功能](#桌面功能) · [从源码构建](#从源码构建)

<p align="center">
  <img src="https://raw.githubusercontent.com/AsherSu/kongdesktop-plugins/503bb83ede1786e385db75e15d97c574e156d4de/previews/noel.webp" width="320" alt="金辉圣诞树实际组件动态预览，金色光丝环绕树身，宝石和星光缓慢转动">
</p>

<p align="center">金辉圣诞树 · 从文字描述生成的实际桌面组件</p>

## 快速开始

### 下载客户端或 SDK

| 下载 | 用途 |
| --- | --- |
| [Windows EXE 版本](https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/KongdesktopSetup-1.0.0.exe) | 安装并使用 Kongdesktop |
| [Windows ZIP 版本](https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/Kongdesktop-1.0.0-win-x64.zip) | 解压后运行客户端 |
| [统一插件 SDK](https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/KongdesktopWidgetSDK-1.0.0.zip) | 让编程助手生成组件，或自行编写、预览和打包 |
| [校验文件](https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/SHA256SUMS.txt) | 校验下载文件的 SHA-256 |

上表对应 **Release v1.0.2**，附件文件名中的版本号仍为 **1.0.0**。其他发布版本见 [Releases](https://github.com/AsherSu/kongdesktop/releases)。

> [!NOTE]
> v1.0.2 是未签名构建。EXE 和 ZIP 版本均内置 mpv 动态壁纸播放器及依赖，ZIP 版本需要 WebView2 Runtime。只安装现成的 `.kong` 组件，无需安装 SDK 或 Node.js。

### 安装现成组件

1. 从下方示例或 [组件仓库](https://github.com/AsherSu/kongdesktop-plugins) 下载 `.kong` 文件，无需解压。
2. 打开 Kongdesktop 的 **插件中心**，点击右上角的 **＋ 安装本地插件**，选择文件并核对所需权限。
3. 在 **已安装** 列表中找到组件，点击 **添加到桌面**。

![Kongdesktop 插件中心，右上角可安装本地插件，已安装列表提供添加到桌面按钮](docs/assets/plugin-center-install.png)

## 真实组件示例

下方展示已发布组件的动态效果。每个组件的 TSX 源码、资源文件、静态截图、动态预览和权限清单都收录在 [kongdesktop-plugins](https://github.com/AsherSu/kongdesktop-plugins)。组件包集中放在该仓库的 [v1.0.0 Release](https://github.com/AsherSu/kongdesktop-plugins/releases/tag/v1.0.0)。

<table>
  <tr>
    <th>从无到有 · 金辉圣诞树</th>
    <th>从无到有 · 皮卡丘电光全息卡</th>
  </tr>
  <tr>
    <td align="center"><img src="https://raw.githubusercontent.com/AsherSu/kongdesktop-plugins/503bb83ede1786e385db75e15d97c574e156d4de/previews/noel.webp" width="240" alt="金辉圣诞树动态效果"></td>
    <td align="center"><img src="https://raw.githubusercontent.com/AsherSu/kongdesktop-plugins/503bb83ede1786e385db75e15d97c574e156d4de/previews/pika-volt.webp" width="240" alt="皮卡丘电光全息卡动态效果"></td>
  </tr>
  <tr>
    <td>仅用文字描述生成黑金圣诞树，金色光丝、粒子和宝石随树身缓慢转动。</td>
    <td>提供皮卡丘图片，生成全息卡。空闲时轻摆，指针移入时改变视角，点击可翻面。</td>
  </tr>
  <tr>
    <td><a href="https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/noel.kong">下载 .kong</a> · <a href="https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/noel">查看源码</a></td>
    <td><a href="https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/pika-volt.kong">下载 .kong</a> · <a href="https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/pika-volt">查看源码</a></td>
  </tr>
</table>

<table>
  <tr>
    <th>一键复刻 · 系统监测</th>
    <th>先预览，再实现 · Docker 夜港</th>
    <th>一键复刻 · 夜空图鉴</th>
  </tr>
  <tr>
    <td align="center"><img src="https://raw.githubusercontent.com/AsherSu/kongdesktop-plugins/503bb83ede1786e385db75e15d97c574e156d4de/previews/system-monitor.webp" width="220" alt="系统监测动态效果，展示处理器、内存、显卡和网络读数"></td>
    <td align="center"><img src="https://raw.githubusercontent.com/AsherSu/kongdesktop-plugins/503bb83ede1786e385db75e15d97c574e156d4de/previews/docker-harbor.webp" width="220" alt="Docker 夜港动态效果，展示容器列表与详情"></td>
    <td align="center"><img src="https://raw.githubusercontent.com/AsherSu/kongdesktop-plugins/503bb83ede1786e385db75e15d97c574e156d4de/previews/fireworks-atlas.gif" width="220" alt="夜空图鉴动态效果，烟花绽放并映在水面上"></td>
  </tr>
  <tr>
    <td>根据参考图还原界面，接入 CPU、内存、GPU 和网络数据。</td>
    <td>先确认可交互的设计预览，再实现容器列表和详情面板。</td>
    <td>根据参考图生成夜空组件，点击地平线上方发射烟花，带拖尾与水面倒影。</td>
  </tr>
  <tr>
    <td><a href="https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/system-monitor.kong">下载 .kong</a> · <a href="https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/system-monitor">查看源码</a></td>
    <td><a href="https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/docker-harbor.kong">下载 .kong</a> · <a href="https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/docker-harbor">查看源码</a></td>
    <td><a href="https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/fireworks-atlas.kong">下载 .kong</a> · <a href="https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/fireworks-atlas">查看源码</a></td>
  </tr>
</table>

“一键复刻”指提供参考图，让编程助手生成与图片相近的桌面组件。系统监测和 Docker 的预览使用示例数据，安装后读取获准访问的本机数据。动图经过缩放或采样，实际表现取决于硬件与渲染模式。金辉圣诞树的粒子层在软件渲染模式下使用内置备用图。

## 自然语言创建组件

<a id="制作第一个组件"></a>

### 1. 下载 SDK

下载并解压上方的 **统一插件 SDK**。制作组件需要 Windows x64 和 **Node.js 22.13 或更高版本**。

### 2. 将 SDK 设为工作目录

在 Codex 等编程助手中打开解压后的 SDK 文件夹，选择能直接看到 `cli.mjs` 和 `kong-widget` 的那一层。首次使用时，让助手在这里运行 `npm ci` 安装依赖。

### 3. 编写提示词

告诉助手你要什么组件、它长什么样、如何动起来。可以只用文字，也可以附上参考图。提示词没有固定格式，下面是金辉圣诞树示例的完整提示词。

```text
创建一棵具有电影级光影效果的高级黑金圣诞树。

使用大量金色微粒、金属球体、红色宝石、
镜面立方体和细碎星尘构建立体圣诞树。

采用香槟金、祖母绿、酒红色配色，
搭配柔和的金色泛光和真实金属反射。

数条金色光丝围绕树身缓慢螺旋流动，
顶部是一颗璀璨的立体黄金五角星，
周围不断散发细小的金色火花。

圣诞树整体优雅缓慢旋转，
灯光具有随机呼吸感，
金色尘埃在空气中自然漂浮。

整体呈现奢侈品圣诞橱窗的视觉质感，
精致、克制、华丽、富有空间层次。

使用kong-widget目录下的skill 生成桌面组件
```

生成后，可以继续让助手调整配色、尺寸和动画，并要求它检查布局、打包成 `.kong` 文件、给出文件的完整路径。仅通过提示词重新生成时，外观会因模型和生成结果而变化。要使用上方演示的同一组件，可直接下载已发布的 `noel.kong` 或源码。

<details>
<summary>使用参考图生成组件</summary>

把图片附在对话中，再描述需要还原的布局和交互。例如系统监测组件使用以下提示词。

```text
使用 kong-widget 的 skill，生成和这张图片一样的系统检测组件。
```

需要读取系统数据时，在提示词里说明数据来源和用途。更多参考图、提示词和预览见 [官网项目的插件指南](https://github.com/AsherSu/kongdesktop-website)。下载该仓库后，在浏览器中打开 `guide.html` 即可查看。

</details>

### 4. 获取 .kong 文件

让助手完成检查和打包，按它提供的路径找到生成的 `.kong` 文件。这是安装包，无需解压。

### 5. 加载插件

打开 Kongdesktop，进入 **插件中心**，点击 **＋ 安装本地插件**，选择生成的 `.kong` 文件并核对权限。

### 6. 添加到桌面

在 **已安装** 列表中找到组件，点击 **添加到桌面**，再把它拖到喜欢的位置。

## 数据来源与权限

纯视觉组件可以将 `manifest.json` 中的 `permissions` 设为空数组 `[]`。读取数据的组件需要声明对应权限，实际可用字段以 [SDK 数据字段表](kong-plugin-sdk/schema/fields.md) 为准。

| 数据源 | 可用数据 | 读取权限 |
| --- | --- | --- |
| CPU | 处理器使用率 | `system.cpu.read` |
| 内存 | 使用率、已用容量、总容量 | `system.memory.read` |
| GPU | 显卡使用率 | `system.gpu.read` |
| 网络 | 实时下载和上传速度 | `system.network.read` |
| 媒体播放 | 曲名、艺人、播放状态、封面 | `media.read` |
| 天气 | 城市、气温、天气状况、湿度、昼夜、来源、更新时间和过期状态 | `weather.read` |
| 日历 | 日期、星期 | `calendar.read` |
| Docker | 本机容器快照，包含名称、运行状态、镜像和端口等信息 | `docker.read` |

### 五个示例需要哪些权限

| 组件 | 声明的权限 |
| --- | --- |
| 金辉圣诞树 | 无 |
| 皮卡丘电光全息卡 | 无 |
| 系统监测 | `system.cpu.read`、`system.memory.read`、`system.gpu.read`、`system.network.read` |
| Docker 夜港 | `docker.read`，需启动本机 Docker 引擎 |
| 夜空图鉴 | 无 |

Docker 夜港用于展示容器状态，不会启动或停止容器。完整权限声明见各组件源码中的 `manifest.json`。需要更多数据源，欢迎通过 [GitHub Issues](https://github.com/AsherSu/kongdesktop/issues) 描述数据类型和使用场景。

## 桌面功能

| 功能 | 用法 |
| --- | --- |
| 桌面组件 | 放置时钟、天气、日历、待办和倒数日，按需要调整位置、尺寸和外观，也可导入自定义 `.kong` 组件。 |
| 壁纸与外观 | 切换静态和动态壁纸，调整任务栏外观。部分个性化材质需要 Windows 11 25H2 或更高版本。 |
| Dock 与启动台 | 固定常用应用、切换窗口、整理桌面图标，按显示器安排布局。 |
| 灵动岛 | 查看媒体播放状态、任务进度与通知。可选的 [Codex 通知与微信摘要](native-rebuild/core/dynamic_island/README.md) 默认关闭。 |
| 插件中心 | 安装本地插件，按桌面、Dock 或灵动岛筛选，在运行诊断中查看各实例日志。 |

## 插件开发

独立组件使用 TSX 编写，`manifest.json` 声明名称、入口、权限和所需能力。在解压后的 SDK 根目录运行以下 PowerShell 命令，可检查、预览和打包已有组件项目。

```powershell
npm ci
node cli.mjs check .\my-widget --layout
node cli.mjs preview .\my-widget
node cli.mjs pack .\my-widget --out .\my-widget.kong
```

将 `my-widget` 替换为组件源码的文件夹名。关闭预览窗口后继续打包。完整说明见 [独立 SDK 快速开始](kong-plugin-sdk/README-SDK.md)、[TSX 组件开发](kong-plugin-sdk/GUIDE.md)、[字段与权限](kong-plugin-sdk/schema/fields.md) 和 [编程助手 Skill](kong-skills/kong-widget/SKILL.md)。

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

当前源码的发布脚本会将 mpv 打包进 EXE 和 ZIP 版本。本地源码构建的播放器准备、完整构建依赖、测试和打包步骤见 [BUILDING.md](BUILDING.md)。已发布 v1.0.2 的依赖说明见上方 [快速开始](#快速开始)。

账号、商店和更新服务由独立后端提供，地址见 [service-endpoints.js](native-rebuild/ui/service-endpoints.js)。

## 项目导航

| 项目或目录 | 内容 |
| --- | --- |
| [native-rebuild](native-rebuild/) | C++ 客户端、Windows 平台集成、界面、测试和安装脚本 |
| [kong-render](kong-render/) | Rust 渲染引擎与组件宿主 |
| [kong-plugin-sdk](kong-plugin-sdk/) | 统一插件 SDK，包含桌面组件、Dock 和灵动岛扩展及主题的开发工具 |
| [kong-skills](kong-skills/) | 供编程助手使用的组件开发指南 |
| [kongdesktop-plugins](https://github.com/AsherSu/kongdesktop-plugins) | 五个实际组件的源码、静态截图、动态预览和 Release 安装包 |
| [kongdesktop-website](https://github.com/AsherSu/kongdesktop-website) | 官网与插件指南，包含参考图、可复制提示词和动态预览 |

## 项目来源与许可

Kongdesktop 基于 [HloongDev/Lumedesktop](https://github.com/HloongDev/Lumedesktop) 修改。

Copyright (C) 2026 AsherSu 作者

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

- **壁纸播放器 mpv**：安装包里的 `wallpaper-runtime/mpv.exe` 是第三方预编译程序（独立进程运行），
  见 `THIRD-PARTY.md` 的 mpv 一节；Kongdesktop 自己写的 mpv 插件 `kongdesktop-mpv-stream.dll` 的源码在
  `native-rebuild/platform/windows/wallpaper/kongdesktop_mpv_stream.cpp`。

**服务端**（账号、壁纸目录与下载、更新信息）不随客户端分发，不在本源码范围内。客户端连接这些
服务的地址写在源码里，你可以改成自己的服务。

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
