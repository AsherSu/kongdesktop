# Kongdesktop 全局通用 GPU 渲染方案

**状态**　2026-12-21，基于 `eb731d0` 的 Windows x64 工作区实现。新构建已默认启用 `auto`。以下为现有代码及实测边界，第 1 节起保留设计目标与发布条件。

**配套复盘**　[六个阶段的旧实现、新实现、优化原理与测量口径](widget-gpu-optimization-report.md) · [8 轮原始数据](assets/widget-gpu-runs.json)

### 当前实现

| 批次 | 已接入 | 适用边界 |
|---|---|---|
| A | [选择策略](../native-rebuild/platform/windows/widget_ui/widget_render_policy.h)、桌面、性能扩展、预览、截图和 `auto` 基准。插件中心运行诊断显示实际路径 | 进程环境变量覆盖默认值。诊断取自实例快照。外部基准计数仅反映提交 |
| B | [分层主窗口](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp) 上的 DComp 前景，低频输入位图。面板、固定区域、底层静态图片 Alpha 共用现有输入语义 | 普通面板保留空白拖动区。仅按像素捕获的底层动态内容保留软件分支。跨进程使用 `WindowFromPoint` 检查目标 HWND，未向用户桌面注入鼠标点击 |
| C | 前景快照叠加纯色、亚克力缓存、玻璃底板、关闭与吸附提示。`WM_PRINTCLIENT` 按需离屏重放 | 玻璃与亚克力仍使用现有系统材质和背景准备。截图允许整帅读回，常规 GPU 动画不读回 |
| D | [共享调度](../native-rebuild/platform/windows/widget_ui/widget_gpu_presenter.cpp) 按显示器选择硬件适配器，按 LUID 复用设备。独立截止时间、等待句柄、隐藏停帧、原生粒子时钟、跨尺寸保留时间、设备重建与预算回退 | 每目标最多两组静态纹理，共 8 MiB。64/256 MiB 为交换链、缓存层和粒子分配估算，未覆盖驱动及全部纹理开销。包内图片按设备、尺寸和像素精确比较复用，弱索引最多 128 项 |
| E | [容器合成器](../native-rebuild/platform/windows/widget_ui/plugin_compositor.h) 为 Dock 图标和灵动岛紧凑区、展开卡片、通知提供同 HWND 的 GPU 前景，延迟生成兼容位图 | 混合路径。父窗口材质、输入与其他控件仍用原画布。倒影、拖动态、部分形变、同一容器内第二个粒子层使用软件兼容。主题槽位提供样式参数 |
| F | [Rust 写入](../kong-render/src/patch_wire.rs) 与 [C++ 读取](../native-rebuild/apps/shell/plugins/widget_patch_wire.h) 协商 `patchWire=1`。相邻相同裁剪状态合批，纯变换跳过透明度层 | 传输内容为无损压缩的 JSON 场景补丁，仍执行原校验。KGP1 头为 20 字节，含小端序号、基准、编码长度和解码长度，正文上限 35000 字节。每 60 次重建一次字典。基准错误仅重发一次当前补丁原文，不重复执行 JS。乱序、截断、越界直接拒绝 |

### 本机验证记录

RX 6750 GRE 10GB，60 Hz，560 × 448。旧 Canvas 测试包 `steady60.kong` 保持原字节，SHA-256 为 `9C6AD693DED74A830E12A9135BD2EFB35735FE03662B59084868D7AF4BAB31CF`。各轮预热 3 秒，再采集 600 次提交。自动与软件各 3 轮，顺序为 GPU、软件、软件、GPU、GPU、软件。表中采用各指标中位数，旧通信协议和粒子样例各单独测一轮。

| 路径 | 每秒提交 | 进程合计 CPU 毫秒 / 提交 | IPC 字节 | 脚本请求 |
|---|---:|---:|---:|---:|
| 旧 Canvas，auto 选择 DComp | 60.00 | 4.17 | 1,634,058 | 600 |
| 旧 Canvas，分层软件绘制 | 60.00 | 8.72 | 1,636,279 | 600 |
| 旧 Canvas，DComp 关闭增量协议 | 60.00 | 4.38 | 6,395,675 | 600 |
| 冬夜序曲，43,006 个粒子，DComp | 60.00 | 0.34 | 0 | 0 |

此样本的 GPU 路径每次提交 CPU 时间降低约 52%，二进制增量将传输量减少约 74%。两项收益分别来自不同对照，不能相加。CPU 包括基准与脚本子进程。提交基准直接使用呈现器，未计完整桌面负载、DWM 实际显示或 GPU 执行时间。[原始结果](assets/widget-gpu-runs.json)已从构建目录的 `global-runs.json` 归档。

- 6 项定向原生测试通过。包括强制软件切换后的屏幕像素、跨进程窗口命中、固定时刻截图、缓存失效、隐藏和暂停、预算拒绝、真实 Dock 与灵动岛四类槽位的提交回执、112 次实例创建及释放。完整 Dock 测试首次在启动台透明命中处失败，单独复测通过。
- 9 个 SDK 示例在 96、144、192 DPI 下成功生成 27 张 GPU 图片。覆盖 binding、extension、gallery、layered-card、orb、scroll-list、text-layout、trends、winter-particles。截图成功未证明所有像素与软件路径一致。
- Rust 测试 26 项通过。插件中心相关 UI 测试 6 项通过、2 项跳过。SDK 测试 30 项通过、12 项失败，失败名称与基线相同。旧容器测试所需的 `kong-plugins/apple-weather/manifest.json` 等仓库样例缺失，原测试无法运行。
- 仍需验证多适配器实机迁移、设备移除、睡眠恢复、完整时长压力、实际显示帧和点击到显示延迟。当前结果不满足全部发布验收条件。

### 复测方法

使用原生 x64 Release 构建目录。默认硬件优先，设置 `KONG_WIDGET_PRESENTER=software` 后重启进程，可单独关闭 GPU。设置 `KONG_WIDGET_PATCH_WIRE=0` 可保留 GPU 并对照旧通信路径。诊断用 `dcomp` 的截图模式在硬件不可用时直接返回错误。

```powershell
$b = 'build-artifacts/native-rebuild/release'
$env:KONG_WIDGET_BIN = (Resolve-Path $b).Path
$env:KONG_TEST_SCREEN = '1'
$env:KONG_TEST_STRESS = '1'
ctest --test-dir $b -R 'widget-gpu-test|widget-canvas-test|widget-plugin-test|native-widget-window-test|widget-display-restore-test|dock-plugin-icons-test' --output-on-failure
node kong-plugin-sdk/cli.mjs capture kong-plugin-sdk/examples/winter-particles --dpi 144 --at 3600 --out "$b/winter.png"
& "$b/KongPluginBenchmark.exe" (Resolve-Path "$b/WinterParticles.kong").Path 1 600 auto
```

屏幕检查需要可见桌面和未被遮挡的测试窗口。压力开关执行 7 轮各 16 个静态和粒子实例的创建、首次提交和释放。正式发布仍需第 7 节的长时间运行和真实显示追踪。

## 1. 用户能得到什么

用户照常让 AI 编写 TSX、打包或导入已有 `.kong`，无需在提示词中指定 GPU、添加渲染权限或改写成粒子节点。宿主根据显示目标、窗口输入规则、设备和资源预算选择绘制路径。插件中心可查看每个实例实际用了哪种渲染方式、哪些工作还在 CPU 执行，以及发生回退的原因。

| 现有插件 | 迁移后的正常路径 | CPU 仍负责 |
|---|---|---|
| 时钟、天气、日历 | 背景缓存，文字或数据变化时重绘，静止期间停帧 | 数据订阅、布局、字形测量 |
| 圆角卡片、透明图片、异形按钮 | GPU 预乘透明合成，按原窗口规则生成输入区域 | 布局变更时更新输入区域 |
| 关键帧、翻转卡片、悬停缩放 | 静态内容保留在纹理中，宿主采样变换、透明度并合成 | 时间轴、事件、命中几何 |
| 旧版 `canvas draw(ctx, frame)` | 原样执行脚本，GPU 批量回放通过校验的绘制命令 | 任意 JS、动态路径生成、跨进程通信与验证 |
| 玻璃、亚克力、纯色底板 | 背景材质与插件前景独立，前景复用统一绘制列表 | 材质策略、输入与必要的背景准备 |
| Dock、灵动岛、性能扩展 | 由父容器在自己的 GPU 目标内合成插件内容 | 容器布局、事件分发、数据订阅 |

**全局**指所有组件入口都执行同一套策略，默认优先硬件加速。静态组件不需要持续占用 GPU。任意 JS 函数继续由隔离运行时执行。不能根据插件名、外观或动画效果自动推断等价的着色器。旧包可以直接获得 GPU 绘制收益，消除旧 Canvas 的脚本计算需要等价的原生动画描述。

## 2. 实验版基线与修改位置

| 位置 | 实验版行为 | 设计目标 |
|---|---|---|
| [WidgetGpuPresenter::Requested](../native-rebuild/platform/windows/widget_ui/widget_gpu_presenter.cpp#L242) | 只有环境变量值为 `dcomp` 才尝试 | 集中解析 `auto / dcomp / software`，按设备能力和实例状态选择 |
| [NativeWidgetWindow::SubmitGpu](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp#L175) | 排除纯色、亚克力、固定命中区、吸附线等情况 | 把背景、前景、系统控件和命中区域分别描述，消除逐帧切换 |
| [WidgetHost::GpuFrame](../native-rebuild/apps/shell/plugins/widget_host.cpp#L1091) | 扫描绘制命令寻找完整不透明矩形 | 用显式窗口命中规则替换 `rectangular`。矩形信息只用于遮挡优化 |
| [桌面实例](../native-rebuild/apps/shell/plugins/desktop_widgets.cpp#L181) 与 [性能扩展](../native-rebuild/apps/shell/performance_session.cpp#L83) | 入口和背景回放不同 | 共用快照构建与呈现策略，兼容旧版可解码的绘制命令 |
| [嵌入插件](../native-rebuild/apps/shell/plugins/embedded_widget_host.cpp#L24) 与 [PluginView](../native-rebuild/platform/windows/widget_ui/plugin_view.h) | 先在 192 DPI 软件画布生成 `WidgetBitmap` | 增加只读场景引用，容器指定真实输出 DPI，保留位图兼容分支 |
| [SDK 桥接](../kong-plugin-sdk/src/bridge.js#L96) 与 [Rust 场景](../kong-render/src/retained.rs#L121) | 动态 Canvas 每帧生成命令，已有局部补丁和布局复用 | 保留补丁语义，增加稳定资源 ID、变化范围和可协商的批量传输 |
| [预览](../native-rebuild/apps/plugin-preview/main.cpp) 与 [基准工具](../native-rebuild/apps/plugin-preview/benchmark.cpp) | 可单独强制 GPU，无法据此确认桌面实际后端 | 新增与正式宿主相同的 `auto` 测试，报告实际路径、降级原因和显示追踪 |

## 3. 架构与自动选择

```mermaid
flowchart TB
    A["新旧 .kong · 隔离 JS"] --> B["旧协议或协商后的批量命令"]
    B --> C["Rust 校验、布局、动画与增量场景"]
    C --> D["只读快照 · 绘制、资源、命中、变更范围"]
    W["窗口偏好、材质、尺寸、DPI、容器"] --> P["宿主选择后端"]
    D --> P
    P --> H["每适配器共享 D3D11 / Direct2D 设备"]
    H --> L["纹理缓存、静态层、动态图层"]
    L --> S["独立窗口 · DirectComposition"]
    L --> E["嵌入组件 · 父容器 GPU 合成"]
    P --> F["兼容回放 · 软件画布与分层窗口"]
    D --> I["UI 线程 · 输入区域、事件与焦点"]
    S --> R["按实例记录提交、显示与回退"]
    E --> R
    F --> R
```

建议新增 `widget_render_policy.{h,cpp}`，作为不访问 HWND 或 COM 的纯决策模块。输入由宿主生成，插件无权指定设备、共享句柄或绕过预算。输出由所有入口共用。

```cpp
enum class RenderMode { Auto, PreferDComp, Software };
enum class Output { Desktop, Embedded, Preview, Capture };
enum class HitMode { Panel, FixedShape, StaticAlpha, DynamicAlpha };
enum class Path { GpuWindow, GpuContainer, GpuOffscreen, Software };
struct RenderDecision {
    Path path;
    HitMode hit;
    FallbackReason reason;
    uint64_t deviceGeneration;
    uint64_t surfaceGeneration;
};
```

决策顺序如下。

1. 显式软件模式、设备不可用或同设备处于故障冷却期时，采用软件回放。`dcomp` 供诊断优先尝试硬件，保留安全回退。配置优先级为进程环境变量、用户设置、发行默认值。
2. 先检查显示目标。嵌入式插件需要父容器能消费 GPU 资源。截图目标允许显式读回。桌面窗口需具备等价的命中与层级方案。
3. 检查命令支持、材质组合与内存。可隔离的不支持内容仅在变更时软件绘制到小纹理，合成仍在 GPU，诊断标记 `mixed`。涉及跨层混合、动态全幅读回或无法保持输入行为时，实例整帧回退。
4. 仅在初始化、设备、输出、材质、命中模式、预算等级或命令能力变化时重新决策。鼠标悬停、焦点框、吸附线与普通动画不触发交换链拆建。失败后记录具体原因，避免逐帧重试。

## 4. 最先解决透明区域与输入

当前软件窗口在面板上绘制极低透明度的拖动区，某些底层组件则依赖可见像素命中。迁移时要分别保留这些语义。Rust 的节点命中表解决窗口内事件分发，Windows 窗口输入区域决定桌面图标能否收到点击，二者必须分别验证。

| 命中规则 | 生成方式 | 更新时机 |
|---|---|---|
| `Panel` | 复用原 `CornerRadius`、底部留白、展开区域、关闭按钮和可拖动底板 | 尺寸、DPI、偏好或布局变化 |
| `FixedShape` | 复用 `ports.hitShape` 的矩形并集或宿主提供的路径 | 命中几何版本变化 |
| `StaticAlpha` | 从已解码 PNG 的 Alpha 及其裁剪、缩放、变换建立有界遮罩，按旧版透明阈值对照 | 资源、尺寸、裁剪或变换变化 |
| `DynamicAlpha` | 能从场景几何准确推导时走形状路径。无法等价表达逐帧像素命中时保留软件窗口 | 能力变化时重新判定 |

**优先验证单窗口方案。** 在当前 `WS_EX_LAYERED` 主 HWND 上绑定 DComp visual，保留低频更新的输入遮罩。使用透明渐变、圆角、镂空 PNG、叠放窗口验证输入、视觉与 DWM 合成能同时成立。平台允许分层窗口作为合成目标，具体组合仍需真机证明。现有双窗口路径继续承担已验证的矩形场景。

若单窗口不能满足目标，采用主窗口负责输入、伴随窗口负责显示的双窗口方案。能用固定区域表达的形状在两个窗口上使用一致的区域边界，避免透明处被下层显示窗口截获。存在发光外溢、阴影或跨进程穿透不一致时，保留旧路径。不能仅凭 `HTTRANSPARENT` 或 `WS_EX_TRANSPARENT` 判断穿透已生效。

使用独立进程的测试窗口放在组件下方，分别点击实心处、圆角外、透明孔洞、按钮、拖动区及缩放边。检查接收进程、目标节点、键盘焦点与捕获释放。逐项对照原软件行为，任何新增的桌面点击阻断都阻止该组合默认上线。

## 5. 所有窗口使用同一份画面描述

将 [NativeWidgetWindow::Paint](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp#L208) 的绘制顺序提取为 `WindowFrame`，包含背景材质、插件内容、宿主装饰、输入区域及尺寸代次。UI 线程解析窗口信息，渲染线程只消费值对象和只读资源。软件与 GPU 回放同一份描述，预览、截图和桌面保持一致。

- **纯色与透明**。统一预乘 BGRA，透明清屏。宿主底色、插件裁剪、展开偏移、关闭按钮、焦点框和吸附线按旧顺序合成。分离显示内容与低透明输入遮罩，避免把遮罩重复叠入画面。
- **亚克力**。先复用 [AcrylicRuntime](../native-rebuild/platform/windows/material/acrylic_background.cpp#L211) 的缓存，把已有背景图片按版本上传。壁纸、区域、缩放或参数变化才更新。后续再迁移背景生成算法。
- **玻璃**。保持 `WidgetMaterialRuntime` 的权限与采集策略。验证材质层在插件前景下方，避免采集到自身。材质不可用时使用原底色，前景可以继续走 GPU。
- **嵌入式容器**。把 [Shell 分发](../native-rebuild/apps/shell/desktop_application.cpp#L1444) 里的 `PluginView` 扩展为场景引用或兼容位图。Dock 和灵动岛按槽位矩形、裁剪、动画透明度和实际 DPI 回放，沿用现有点击路由。父容器仍使用 CPU 位图时保持软件路径。验收要求从子内容到父容器显示全程无持续 GPU 回读。
- **截图**。`WM_PRINTCLIENT` 优先读取最近有效截图，缺失时对同一快照按需重放。SDK `capture` 接受固定时间与视角，记录真实后端。常规动画不维护 CPU 镜像。

## 6. 让普通插件真正减少工作量

### 6.1 图层与资源

保留 Rust 场景树，按节点稳定 ID 和绘制顺序生成连续的绘制区段。把内容、布局、裁剪、变换和透明度分别版本化。对连续多帧不变且重绘成本较高的区段缓存纹理。一次性文本、快速变化的路径和过大离屏层避免缓存。

例如一个组件由背景图、12 个刻度、动态指针、文字和光效组成。背景与刻度只栅格化一次，指针只改矩阵，数字变化才重新绘制文字，光效单独按需更新。缩放或 DPI 改变时重新生成清晰纹理，动画时间保留。

| 变化 | 最小处理范围 |
|---|---|
| 仅平移、旋转、透明度 | 更新合成参数和对应命中几何。保持组透明度与原顺序 |
| 文字或数据变化 | 重绘变化区段，只有测量结果影响布局时重新布局 |
| Canvas 路径变化 | 更新该节点的绘制命令或顶点数据，复用前后静态区段 |
| 元素移动、删除、模糊范围变化 | 合并新旧边界，扩展抗锯齿、阴影和模糊半径，重绘被暴露内容 |
| 设备丢失、DPI 或尺寸变化 | 重建目标和相关缓存，保留逻辑时间、交互和插件状态 |

先完成图层复用与整帧 GPU 合成，再按数据引入局部更新。采用 `Present1` 时必须追踪每个后缓冲的内容版本及跨帧损坏区域，无法证明像素正确时整帧重绘。单纯传入脏矩形无法修复陈旧像素。

同一适配器只共享不可变包资源。纹理键包含内容摘要、设备代次、尺寸、像素格式与采样配置。媒体封面、用户数据和临时画布按权限与实例隔离。预算覆盖交换链、后台待释放资源、D2D 缓存、粒子和离屏层。沿用 64 MiB 每实例、256 MiB 全局作为初始软预算，按集显和多实例实测调整，先驱逐空闲资源再降级。

### 6.2 动画与 Canvas

统一单调时钟驱动现有关键帧、弹簧、仪表、粒子和素材动画。布局稳定的属性由宿主更新。命中几何与画面使用同一时刻和版本。暂停、隐藏、重新显示、拖动、尺寸变化和设备重建不重启时间轴。禁止依靠组件名或源码匹配启用加速。

动态 Canvas 保留回调时序和状态语义。第一步复用已校验的路径、画刷和从 Rust 到 C++ 的结构化数据，减少重复 JSON 解析。第二步对新运行时协商二进制 Canvas 批次。旧包继续按旧协议工作。协议改造独立发布，不阻塞默认 GPU 绘制。

| 部分 | 约束 |
|---|---|
| 握手 | 双方都声明批量传输能力才启用。老宿主与旧包走原有消息格式 |
| 帧与补丁 | 帧头含版本、长度、序号和基准版本。完整校验通过后原子替换，基准缺失时请求完整快照 |
| 批处理 | 只合并顺序相邻、裁剪和混合状态兼容的命令。文字、半透明叠加和效果边界保持原顺序 |
| 隔离 | 校验长度乘法、字节偏移、数量、资源所属实例、有限数值及原有配额。插件无 GPU 句柄和着色器编译权限 |
| 背压 | 可覆盖尚未绘制的完整快照。增量补丁必须依次应用到保留场景后才能合并。事件、持久化和操作回执不丢弃 |

先测普通管道的二进制批次成本。只有通信拷贝仍是主要开销时才评估有界共享内存，避免增加无收益的跨进程生命周期管理。

### 6.3 多实例调度与恢复

沿用现有共享渲染服务，每适配器管理一个设备上下文和资源池。实例拥有独立时间轴、最新快照和截止时间。按可见性、请求帧率、当前显示器刷新及硬件就绪情况调度。静态组件只在变脏时提交，纯动画不启动数据采样，多个组件同时就绪时轮转，单个交换链拥堵不阻塞其他组件。

以 `instanceLifetime + deviceGeneration + surfaceGeneration + sceneVersion` 过滤迟到回执。软件与 GPU 切换时先准备新画面，首帧成功再移除原画面。切换保留 HWND、插件进程、权限、焦点与状态。单组件超限局部回退，设备丢失只影响对应适配器。记录失败阶段、HRESULT、重试时间与最终后端。

## 7. 交付次序与默认启用条件

| 批次 | 优先级 | 可独立交付的结果 | 退出条件 |
|---|---|---|---|
| A | P0 | 统一后端策略、诊断、正式桌面与预览对照 | 任一旧包能解释实际后端和回退原因，软件强制开关可用 |
| B | P0 | 命中与绘制分离，圆角、透明、纯色、静态异形 | 跨进程输入矩阵通过，普通插件不需要完整矩形底色 |
| C | P0 | 统一窗口描述、玻璃前景、亚克力缓存、系统装饰 | 切换材质、拖动、吸附、截图无黑窗、错层或持续回读 |
| D | P0 | 静态层、资源复用、原生时间轴与多刷新率调度 | 普通旧包同场景测出收益，静态、暂停、隐藏无重复提交 |
| E | P1 | 性能扩展、Dock、灵动岛父容器接入 | 各槽位独立验收，统计真正完成 GPU 合成的容器 |
| F | P1 | Canvas 批处理、二进制补丁及协议兼容 | 新旧包混跑、无效批次拒绝、重同步和回放一致性通过 |

A 至 D 完成后可先对已验证的独立桌面组件默认启用 `auto`。E 完成前单独公布嵌入组件覆盖率。F 用于降低高频 Canvas 成本。全程保留 `software` 应急模式，按组合关闭有问题的路径。

### 7.1 测试样本与指标

使用固定的旧版成品包以及[仓库示例](../kong-plugin-sdk/examples)中的 `binding`、`gallery`、`layered-card`、`orb`、`scroll-list`、`text-layout`、`trends`、`extension`。补充透明镂空、混合材质和多实例样例。`winter-particles` 只承担专用特效回归。旧包按原字节导入并核对摘要，禁止重打包后当作兼容结果。

下列阈值为建议发布门槛，尚无全量实测结论。

| 维度 | 验收门槛 |
|---|---|
| 覆盖 | 发布前冻结样本清单。已声明支持组合全部通过。按独立桌面、嵌入槽位分别公布 GPU、混合、软件、未验证数量及原因，不能剔除回退项 |
| 正确性 | 96 / 144 / 192 DPI，透明边缘、文本布局、焦点和输入目标对照。新增输入阻断、黑窗、点击错位、崩溃均为发布阻断项 |
| 稳态 | 静态、隐藏、暂停且无数据变化时，稳定后 30 秒内无重复提交。GPU 直达实例常规动画整帧读回次数为 0 |
| 性能 | 同一旧动态包、物理尺寸、刷新率和画质，预热 10 秒，交替采集 3 轮各 60 秒。代表性重绘样例每显示帧 CPU 中位数至少下降 25%，低频样例另看每分钟 CPU 与唤醒数 |
| 帧与响应 | 60 Hz 持续动画目标每秒实际显示至少 59 帧，点击至显示 P95 ≤ 50 ms。高刷新按目标周期单独评估。没有实际显示追踪时只报告提交率 |
| 稳定性 | 1 / 4 / 8 / 16 个混合实例，覆盖至少 30 分钟运行、100 次增删、跨屏、睡眠恢复和设备故障。验证资源可释放、无实例饿死和持久状态损失 |

实例诊断至少显示 `requestedMode`、`actualPath`、`fallbackReason`、`hitMode`、`adapter`、`targetHz`、`jsFrameRequests`、`ipcBytes`、`cacheHits`、`residentBytes`、`readbackBytes`、`submissions` 和 `displayedFrames`。实际显示计数无法采集时保留空值。日志不记录插件绘制内容或用户数据。

### 7.2 Windows 平台核对项

实施时对照 Microsoft Learn 的 *Basic concepts (DirectComposition)*、*Window Features / Layered Windows*、*WM_NCHITTEST message*、*Performance Considerations and Best Practices* 与 *Flip model, dirty rectangles, scrolled areas*。单窗口输入遮罩与 DComp 前景的组合属于待验证原型，保留双窗口和软件基线用于对照。
