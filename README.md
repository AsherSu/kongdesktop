<h1 align="center">
  <img src="docs/design/icon-v2/kongdesktop.svg" width="48" align="top" alt="Kongdesktop Logo">
  Kongdesktop
</h1>

<h2 align="center">
  可编程的 Windows 桌面工作区
  <br>
  统一管理壁纸、组件、Dock 和灵动岛
</h2>

<div align="center">

[![Release](https://img.shields.io/github/v/release/AsherSu/kongdesktop.svg)](https://github.com/AsherSu/kongdesktop/releases)
[![Downloads](https://img.shields.io/github/downloads/AsherSu/kongdesktop/total.svg)](https://github.com/AsherSu/kongdesktop/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D6.svg)](https://github.com/AsherSu/kongdesktop)
[![License](https://img.shields.io/badge/license-PolyForm--Noncommercial--1.0.0-blue.svg)](LICENSE)

</div>

<p align="center">
  <img src="docs/assets/kongdesktop-explore.jpg" width="100%" alt="Kongdesktop 探索页">
</p>

<table align="center">
  <tr>
    <td align="center" width="33%">
      <a href="https://github.com/AsherSu/kongdesktop/releases/tag/v1.0.2"><strong>下载 Windows 客户端</strong></a>
      <br>EXE 安装包和便携版 ZIP
    </td>
    <td align="center" width="33%">
      <a href="https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/KongdesktopWidgetSDK-1.0.0.zip"><strong>下载 Widget SDK</strong></a>
      <br>创建、预览和打包桌面组件
    </td>
    <td align="center" width="33%">
      <a href="https://github.com/AsherSu/kongdesktop-plugins"><strong>浏览示例组件</strong></a>
      <br>源码、预览和 .kong 安装包
    </td>
  </tr>
</table>

---

## Kongdesktop 是什么

Kongdesktop 是面向 Windows 10 / 11 x64 的桌面美化与可编程组件平台。

它把壁纸、桌面组件、Dock、启动台、任务栏外观和灵动岛放进同一个工作区。你可以管理现成组件，也可以使用 TSX 编写自己的组件，将文字描述或参考图交给编程助手，最后生成可以安装和分享的 .kong 文件。

Kongdesktop 的核心价值是把桌面视觉、系统数据、交互动画和原生 Windows 能力连接到同一条工作流中。

---

## Feature Showcase

### 统一的桌面工作区

在一个客户端中管理桌面布局、壁纸、组件实例、Dock、灵动岛和外观设置。组件可以按显示器安排位置、尺寸和显示状态。

<!-- 图片插槽：可以添加 docs/assets/readme/desktop-workspace.png -->

### 壁纸与 Windows 外观

支持静态壁纸和动态壁纸，也可以调整任务栏外观、桌面图标和显示器布局。动态壁纸使用独立播放器运行，桌面组件仍由 Shell 统一管理。

<!-- 图片插槽：可以添加 docs/assets/readme/wallpaper-and-appearance.png -->

### 可编程桌面组件

组件使用 TSX 编写，支持文本、图片、渐变、Canvas、Three.js、WebGL、动画、粒子和交互逻辑。

组件可以读取获准的数据源，响应鼠标和键盘输入，并通过布局检查适配不同尺寸和显示缩放。

<p align="center">
  <img src="docs/assets/pika-volt.gif" width="300" alt="皮卡丘电光全息卡动态组件">
</p>

<p align="center">组件可以同时拥有视觉表现、动画、交互和数据绑定。</p>

### 插件中心与权限确认

插件中心支持安装本地 .kong 文件、查看组件权限、管理桌面实例、回滚版本和查看运行诊断。

<p align="center">
  <img src="docs/assets/plugin-center-install.png" width="100%" alt="Kongdesktop 插件中心">
</p>

### 从自然语言或参考图开始制作

你可以描述组件的视觉风格、数据来源和交互方式，也可以附上参考图。编程助手根据 kong-widget skill 生成组件源码，SDK 负责检查、预览、截图、性能测试和打包。

~~~text
创建一个深色玻璃风格的系统监测组件。
显示 CPU、内存、GPU 和网络速度。
支持悬停高亮、紧凑布局和窗口缩放。
使用 kong-widget skill 生成组件，并打包成 .kong 文件。
~~~

### Dock、启动台与灵动岛

Dock 负责固定常用应用和切换窗口，启动台用于整理桌面图标，灵动岛用于展示媒体播放状态、任务进度和通知。

<!-- 图片插槽：可以添加 docs/assets/readme/dock-and-dynamic-island.png -->

### 原生运行时与渲染引擎

C++ Shell 负责 Windows 窗口、生命周期、系统接口和持久化。WebView2 提供管理界面。Rust 组件宿主和渲染引擎负责插件执行与绘制。

独立的进程边界、协议通信和渲染回退路径让桌面组件更容易调试和扩展。

<!-- 图片插槽：可以添加 docs/assets/readme/architecture.png -->

---

## Complete Feature List

### 桌面与外观

| 功能 | 说明 |
| --- | --- |
| **桌面组件** | 放置时钟、天气、日历、待办、倒数日和自定义 .kong 组件 |
| **静态壁纸** | 使用本地图片作为桌面背景 |
| **动态壁纸** | 使用内置 mpv 播放动态壁纸 |
| **任务栏外观** | 调整任务栏材质、颜色和显示方式 |
| **桌面图标** | 管理图标显示、位置和桌面布局 |
| **多显示器** | 按显示器安排壁纸和组件实例 |

### Dock 与灵动岛

| 功能 | 说明 |
| --- | --- |
| **Dock** | 固定常用应用、切换窗口和整理启动项 |
| **启动台** | 通过统一界面访问桌面应用和工具 |
| **灵动岛** | 展示媒体播放、任务进度、通知和摘要 |
| **媒体控制** | 查看曲名、艺人、播放状态和封面 |
| **窗口与托盘** | 支持托盘驻留、窗口恢复和后台服务 |

### 组件与插件

| 功能 | 说明 |
| --- | --- |
| **TSX 组件** | 使用 TypeScript、JSX 和 SDK API 编写组件 |
| **2D 与 3D** | 支持 Canvas、Three.js、WebGL 和 GPU 场景 |
| **交互动画** | 支持鼠标、键盘、点击动作和动画状态 |
| **插件打包** | 生成可安装、可分享和可回滚的 .kong 文件 |
| **插件中心** | 安装本地插件，管理实例和查看诊断 |
| **权限清单** | 通过 manifest.json 声明组件能力 |

### 本机数据

| 数据源 | 可用数据 | 权限 |
| --- | --- | --- |
| CPU | 处理器使用率 | system.cpu.read |
| 内存 | 使用率、已用容量、总容量 | system.memory.read |
| GPU | 显卡使用率 | system.gpu.read |
| 网络 | 下载和上传速度 | system.network.read |
| 媒体播放 | 曲名、艺人、播放状态、封面 | media.read |
| 天气 | 城市、气温、天气状况、湿度和更新时间 | weather.read |
| 日历 | 日期和星期 | calendar.read |
| Docker | 容器名称、状态、镜像和端口 | docker.read |
| 磁盘 | 本地固定磁盘总量、剩余量和可用量（仅固定磁盘，每 15 秒刷新） | system.storage.read |

---

## 官方组件示例

| 组件 | 体验 | 链接 |
| --- | --- | --- |
| 金辉圣诞树 | 文字生成的黑金圣诞树，包含光丝、粒子、宝石和旋转动画 | [下载](https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/noel.kong) · [源码](https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/noel) |
| 皮卡丘电光全息卡 | 图片生成的全息卡，支持悬停视角、翻面和动态光效 | [下载](https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/pika-volt.kong) · [源码](https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/pika-volt) |
| 系统监测 | 展示 CPU、内存、GPU 和网络读数 | [下载](https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/system-monitor.kong) · [源码](https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/system-monitor) |
| Docker 夜港 | 展示本机 Docker 容器列表和详情 | [下载](https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/docker-harbor.kong) · [源码](https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/docker-harbor) |
| 夜空图鉴 | 点击发射烟花，包含拖尾和水面倒影 | [下载](https://github.com/AsherSu/kongdesktop-plugins/releases/download/v1.0.0/fireworks-atlas.kong) · [源码](https://github.com/AsherSu/kongdesktop-plugins/tree/v1.0.0/plugins/fireworks-atlas) |

更多动态预览、提示词和参考图见 [官网插件指南](https://github.com/AsherSu/kongdesktop-website)。

---

## 安装

### Windows EXE

从 [GitHub Releases](https://github.com/AsherSu/kongdesktop/releases/tag/v1.0.2) 下载安装程序并按向导完成安装。

### Windows ZIP

下载便携版 ZIP，解压后运行客户端。ZIP 版本需要 WebView2 Runtime。

### 安装组件

1. 下载 .kong 文件，不需要解压。
2. 打开 Kongdesktop 的插件中心。
3. 选择 **安装本地插件**。
4. 查看权限并确认安装。
5. 在已安装列表中点击 **添加到桌面**。

> [!NOTE]
> 当前发布版本为未签名构建。安装包和便携版内置 mpv 动态壁纸播放器及依赖。只安装现成的 .kong 组件时，不需要安装 SDK 或 Node.js。

---

## 创建自己的组件

### 环境要求

- Windows x64
- Node.js 22.13 或更高版本
- Kongdesktop Widget SDK
- 可选的编程助手，例如 Codex

### 初始化、检查、预览和打包

在 SDK 根目录运行：

~~~powershell
npm ci
node cli.mjs init ./my-widget dev.local.my-widget --template blank
node cli.mjs check ./my-widget --layout
node cli.mjs preview ./my-widget
node cli.mjs capture ./my-widget --out ./preview.png
node cli.mjs pack ./my-widget --out ./my-widget.kong
~~~

关闭预览窗口后继续打包。生成的 .kong 文件可以直接导入插件中心。

### 使用项目 skill

组件开发入口是 [kong-widget skill](kong-skills/kong-widget/SKILL.md)。

视觉设计入口是 [kong-design-router](kong-skills/kong-design-router/SKILL.md)。

SDK 也提供技能检索命令：

~~~powershell
node cli.mjs skills "工业风 仪表盘" --json
node cli.mjs skills --read <skill-id> --json
~~~

---

## 从源码构建

Kongdesktop 的 Windows 原生部分需要 Visual Studio 2022、Windows SDK、CMake 3.25+、Ninja、Node.js 22.13+ 和 Rust 的 x86_64-pc-windows-msvc 工具链。

~~~bat
chcp 65001
npm ci --prefix kong-plugin-sdk
cd native-rebuild
cmake --preset windows-release
cmake --build --preset windows-release --target KongdesktopShell KongdesktopLauncher
../build-artifacts/native-rebuild/release/KongdesktopShell.exe
~~~

完整依赖、测试、打包和发布说明见 [BUILDING.md](BUILDING.md)。

---

## 项目结构

| 目录 | 内容 |
| --- | --- |
| [native-rebuild](native-rebuild/) | C++ Shell、Windows 集成、WebView2、界面、测试和安装脚本 |
| [kong-render](kong-render/) | Rust 渲染引擎与组件宿主 |
| [kong-plugin-sdk](kong-plugin-sdk/) | TSX 组件 SDK、CLI、预览、检查、截图和打包工具 |
| [kong-skills](kong-skills/) | 组件开发和视觉设计 skill |
| [docs](docs/) | 产品文档、设计稿、架构说明和截图 |
| [组件仓库](https://github.com/AsherSu/kongdesktop-plugins) | 官方示例组件源码和 Release |
| [官网仓库](https://github.com/AsherSu/kongdesktop-website) | 官网、参考图、提示词和插件指南 |

架构导读见 [docs/codebase-overview.zh-CN.md](docs/codebase-overview.zh-CN.md)。

---

## README 图片插槽

下列文件名可以直接作为后续截图的放置位置。补图后，把对应的说明改成图片标签即可。

| 建议文件 | 推荐内容 |
| --- | --- |
| docs/assets/readme/desktop-workspace.png | 登录后的本地桌面工作区和多个组件 |
| docs/assets/readme/wallpaper-and-appearance.png | 静态壁纸、动态壁纸和任务栏外观 |
| docs/assets/readme/dock-and-dynamic-island.png | Dock、启动台和灵动岛同时出现 |
| docs/assets/readme/architecture.png | 组件宿主、渲染引擎和 Shell 的架构图 |
| docs/assets/readme/widget-editor.png | 编程助手生成组件和 SDK 检查过程 |
| docs/assets/readme/widget-gallery.png | 多个官方组件的桌面效果 |

---

## 项目来源与许可

Kongdesktop 基于 [HloongDev/Lumedesktop](https://github.com/HloongDev/Lumedesktop) 修改。

本项目自有代码和素材按 [PolyForm Noncommercial License 1.0.0](LICENSE) 发布，仅允许个人及其他非商业目的使用，禁止商业使用。第三方组件保留其原有许可，清单和对应义务见 [THIRD-PARTY.md](THIRD-PARTY.md)。

账号、商店目录和更新服务由独立后端提供，不随客户端源码分发。客户端连接地址见 [native-rebuild/ui/service-endpoints.js](native-rebuild/ui/service-endpoints.js)，可以按需要改成自己的服务。

## 免责声明

- 本项目源代码主要用于学习、研究和技术交流。
- 在线音乐功能需要用户使用本人的第三方平台账号，并遵守对应平台的用户协议。
- 本项目不提供破解、解锁会员、绕过付费或导出受保护内容的功能。
- 使用第三方服务产生的账号限制、服务中断或其他后果由使用者自行承担。
- 本程序按现状提供，不提供明示或默示担保，具体条款以 [LICENSE](LICENSE) 为准。
