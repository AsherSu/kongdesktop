# Kongdesktop 桌面组件原生 GPU 渲染设计

| 项目 | 内容 |
|---|---|
| 状态 | 历史设计。当前默认启用策略见[全局 GPU 方案](global-widget-gpu-design.md) |
| 日期与代码基线 | 2026-12-21 · `eb731d0` |
| 适用范围 | Windows 10 / 11 x64，首批覆盖独立 V2 桌面组件 |
| 技术选型 | D3D11、Direct2D 设备上下文、DirectWrite、DXGI、DirectComposition |
| 验收样例 | 《冬夜序曲》粒子圣诞树、普通文字和图片组件、持续绘制的旧版 Canvas |

## 0. 第一版实验记录

本节记录最初的手动启用版本。改造前后逐项对照见[插件 GPU 优化复盘](widget-gpu-optimization-report.md)。当前默认模式、容器支持和实测范围见[全局 GPU 实现与验收](global-widget-gpu-design.md)。

**启用方式**。新编译的 Shell 和预览程序只在进程环境变量 `KONG_WIDGET_PRESENTER=dcomp` 下尝试 GPU。默认和 `software` 都使用原路径。`auto` 尚未开放。旧版客户端不认识 `paint.particles`，需要本次构建的宿主。使用 Visual Studio x64 工具环境构建，Windows SDK 需包含 `fxc.exe`。

在仓库根目录执行以下命令即可单独运行示例，不需要安装桌面实例。

```powershell
$bin = (Resolve-Path 'build-artifacts/native-rebuild/release').Path
$env:KONG_WIDGET_BIN = $bin
$env:KONG_WIDGET_PRESENTER = 'dcomp'
node kong-plugin-sdk/cli.mjs pack kong-plugin-sdk/examples/winter-particles --out "$bin/WinterParticles.kong"
& "$bin/KongPluginPreview.exe" "$bin/WinterParticles.kong"
& "$bin/KongPluginBenchmark.exe" "$bin/WinterParticles.kong" 1 600 dcomp
node kong-plugin-sdk/cli.mjs capture kong-plugin-sdk/examples/winter-particles --at 3600 --out "$bin/winter.png"
```

| 已接通的功能 | 实现边界 |
|---|---|
| [共享呈现器](../native-rebuild/platform/windows/widget_ui/widget_gpu_presenter.cpp) 与 [桌面窗口](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp) | 单个默认硬件设备，共享工作线程，每窗口交换链和可替换快照。桌面仅对透明模式下带全幅不透明矩形底色的独立 V2 包尝试 GPU。预览可单独启用 |
| [GPU 画布](../native-rebuild/platform/windows/widget_ui/widget_canvas.cpp) 与 [场景回放](../native-rebuild/apps/shell/plugins/widget_host.cpp) | 复用现有绘制顺序、字体和图像缓存。仅显式截图回读像素。沿用现有 FFI 命令的受限数据字段传递 Rust 校验后的粒子描述 |
| [粒子渲染器](../native-rebuild/platform/windows/widget_ui/widget_particles.cpp) 和 [着色器](../native-rebuild/platform/windows/widget_ui/widget_particles.hlsl) | 每组件一个 `winterTree.v1` 节点，树与雪合计最多 65,536 个实例。一次实例绘制、HDR mip 链和合成，输出作为 2D 图层。`dragRotate` 在树身中部启用宿主相机拖动，角度偏移只存在当前实例内 |
| 调度与故障恢复 | 60 Hz 高精度时钟，延迟等待对象与非阻塞 `Present(0)`。暂停或隐藏时停止持续绘制。可恢复设备错误每分钟尝试一次重建，失败转软件。预算只估算交换链、粒子缓冲和中间纹理，不包含驱动和全部 D2D 缓存 |
| [可见窗口基准](../native-rebuild/apps/plugin-preview/benchmark.cpp) | `layered` 和 `dcomp` 均为单实例，预热 3 秒。只统计成功提交和主线程收到的通知，`displayedFrames` 保持空值。纯静态包和静态替代图没有连续帧，不能用于这两种模式 |

**本机观察**。RX 6750 GRE，560 × 448，96 DPI。稳定粒子场景 600 次提交用时约 10 秒，通知间隔 P95 17.20 ms，期间脚本帧请求与 IPC 字节增量均为 0。旧版 420 点 Canvas 的 60 FPS 副本在 180 次提交的单次对照中，软件与 GPU 两组每次提交的进程 CPU 时间约 8.94 和 4.25 ms。CPU 时间受机器负载与取样精度影响。以上结果不构成第 8 节的同画质浏览器验收。

**待验证和扩展**。尚缺 ETW 实际显示帧、同画质浏览器 GPU 时间、跨适配器迁移、长期多实例和真实设备移除测试。变更尺寸时重建表面会重启粒子进场。`WM_PRINTCLIENT` 仍使用旧软件位图，需精确截图时使用 SDK `capture`。当前预设按网页效果重新实现，分支位置和亮度有差异。未扩大默认启用范围。

## 1. 决策与交付边界

保留 TSX、插件进程隔离、Rust 保留模式场景树和现有 `.kong` 包。让宿主在同一块 GPU 上完成绘制、特效和窗口合成。普通动画帧不读回像素，静止组件不持续提交，纯粒子动画不逐帧唤醒插件。

分两条验收线推进。先用原封不动的 V2 包验证新窗口、GPU 画布和兼容性，再用新增粒子节点验证四万级粒子、三维旋转和 Bloom。第一条线复用现有 Canvas 指令，JS 仍需生成路径。第二条线把运动方程放到宿主的着色器中，才能消除逐粒子脚本和通信开销。

首版不嵌入浏览器，不支持直接载入 Three.js 网页或任意插件着色器。Dock、灵动岛、壁纸、内置组件、玻璃采集和嵌入式插件维持现有路径。新后端按实例启用，软件渲染继续承担兼容、故障恢复和旧包截图。

## 2. 现状与证据

| 现有环节 | 源码依据 | 改造点 |
|---|---|---|
| 动画驱动 | [WidgetHost 工作线程](../native-rebuild/apps/shell/plugins/widget_host.cpp#L601) 同时处理关键帧和 Canvas 时钟 | 区分脚本采样、原生动画和可提交时机，避免多路时钟重复绘制 |
| 插件通信 | [请求与提交](../native-rebuild/apps/shell/plugins/widget_host.cpp#L659) 通过管道传输 JSON，同一提交在 C++ 多次解析 | 先复用解析结果，再按实测决定是否扩展协议 |
| 场景输出 | [Rust FFI](../kong-render/src/ffi.rs#L56) 生成命令和命中数据，[C++ Sample](../native-rebuild/apps/shell/plugins/widget_host.cpp#L279) 转成绘制列表 | 保留场景校验和布局，跨线程传递拥有数据的不可变快照 |
| 画布 | [WidgetCanvas](../native-rebuild/platform/windows/widget_ui/widget_canvas.cpp#L189) 用软件 Direct2D 绘制到 WIC，完成后 `CopyPixels` | 接入同设备的 DXGI 表面，GPU 帧只执行 `EndDraw` |
| 窗口 | [NativeWidgetWindow](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp#L164) 调用 [LayeredSurface](../native-rebuild/platform/windows/widget_ui/layered_surface.h#L23) 复制到 DIB 并提交 | GPU 前景通过交换链显示，独立保留输入语义 |
| 可选 Vello | [命令分派](../native-rebuild/apps/shell/plugins/widget_host.cpp#L362) 只处理部分几何，[GPU 后端](../kong-render/gpu/src/lib.rs#L27) 有回读和等待 | 保留原实验入口，新路径跳过该分派，防止回读后再上传 |
| 现成参考 | [材质窗口与交换链](../native-rebuild/platform/windows/material/material_engine.cpp#L712) 已有预乘透明、延迟等待和视觉树代码 | 参考初始化、错误处理和资源生命周期，组件绘制不依赖材质捕获权限 |

560 × 448、BGRA8、60 帧每秒时，现有两次整帧复制的有效载荷为 `560 × 448 × 4 × 2 × 60`，约 115 MiB/s。200% DPI 下约 459 MiB/s。该数值只描述复制量，不能推算实际加速比。

### 2.1 已有测试的口径

开发机为 RX 6750 GRE 10GB，刷新率约 60 Hz。以下结果来自本地外部样例 `WinterNocturne`，源包和网页未随本设计入库。

| 场景 | 实际工作量 | 观察值 |
|---|---|---|
| 无头 Chrome，ANGLE D3D11 | 560 × 448 CSS 像素，实际画布 627 × 501，41,936 个树体粒子和 1,070 个天气粒子 | 420 个回调间隔，约 60 Hz，P95 约 17 ms |
| Kong 24 FPS 临时副本 | 560 × 448，96 DPI，背景与一张树体图，最多 420 个动态点，关闭树图进场淡入 | `live` 离屏约 24 次绘制/秒 |
| Kong 60 FPS 临时副本 | 与前一行相同，仅提高 Canvas 请求频率 | `live` 离屏约 60 次绘制/秒 |

原组件的进场淡入会额外触发重绘。网页回调、离屏完成、交换链提交、桌面实际显示分别统计。前期进程 CPU 采样只用于寻找方向，画质、像素量和呈现路径不同，不能据此认定新后端已经达到目标。现有 `animation` 和 `data` 回放在该包上出现过 `benchmark frame failed`，应先补齐超时诊断，再用于持续集成。

现行 SDK 的高刷新上限为 **144 FPS**。[运行时校验](../kong-plugin-sdk/v2/bridge.js#L224)、[高刷新测试](../kong-plugin-sdk/v2/canvas.test.mjs#L119) 和 [Rust 校验](../kong-render/src/retained.rs#L302) 一致。`V2.md` 的 60 FPS 描述已落后。首批以 60 FPS 验收，保留 `canvas.highRefresh`。现有 [Canvas 配额](../kong-render/src/canvas.rs) 和 [1 MiB 包限制](../native-rebuild/apps/shell/plugins/widget_catalog.h#L9) 继续生效。

## 3. 目标架构

```mermaid
flowchart TB
    JS["隔离进程 · TSX / 旧 Canvas"] -->|"状态、事件、场景补丁"| HOST["WidgetHost 工作线程"]
    HOST --> RUST["Rust 校验、布局、采样"]
    RUST --> SNAP["不可变场景快照与命中表"]
    SNAP --> UI["UI 线程 · 窗口、输入、尺寸"]
    UI -->|"最新快照、尺寸代次、可见性"| QUEUE["每实例一个待绘帧"]
    QUEUE --> RT["共享渲染线程 · 调度与设备管理"]
    RT --> D2D["Direct2D / DirectWrite"]
    RT --> D3D["D3D11 粒子与 Bloom"]
    D2D --> TARGET["同设备 GPU 表面"]
    D3D --> TARGET
    TARGET --> CHAIN["每窗口 DXGI 交换链"]
    CHAIN --> DC["DirectComposition → DWM"]
    RT -->|"异步提交回执或错误"| UI
    UI -->|"兼容或恢复"| SW["WIC → DIB → UpdateLayeredWindow"]
```

### 3.1 线程、对象与数据所有权

| 执行位置 | 负责 | 约束 |
|---|---|---|
| 插件子进程 | TSX、状态、手势回调、老 Canvas | 无设备、窗口、共享纹理或着色器句柄 |
| `WidgetHost` 工作线程 | 管道通信、Rust 采样、生成快照 | FFI 指针在返回方允许的期限内复制，不能跨下一次采样持有 |
| UI 线程 | HWND、消息、窗口层级、拖动、焦点、命中、显示回执 | 不等待垂直同步，不在持有宿主锁时调用渲染器 |
| 共享渲染线程 | D3D11 immediate context、D2D 设备上下文、DComp 视觉树、资源缓存、提交 | 同一设备只在该线程执行绘制和资源销毁，禁止回调插件或同步发窗口消息 |

首版为 Shell 创建一个组件渲染服务，按适配器 LUID 管理设备。每个设备共享着色器、纹理缓存和 Direct2D 设备。每个实例单独拥有交换链、视觉节点、时钟、命中快照和待绘槽位。跨屏时先保持原设备，只有适配器不再可用或经测量需要迁移时才重建设备资源。

### 3.2 拆分现有 `Draw`

[现有 `WidgetHost::Draw`](../native-rebuild/apps/shell/plugins/widget_host.cpp#L1035) 同时承担尺寸同步、命令回放和输入状态更新。[桌面实例](../native-rebuild/apps/shell/plugins/desktop_widgets.cpp#L147) 的绘制回调还读取窗口偏好。直接把整个回调搬到渲染线程会产生窗口访问和命中竞态。

拟在 `WidgetWindowPorts` 末尾增加可选的快照提供接口，保留旧 `draw`。快照类型放在平台绘制公共层，避免 `widget_ui` 反向依赖 Shell。第一阶段将旧软件回放也接到同一份命令列表，确保两条路径按相同顺序绘制。

```cpp
// 接口草案，省略命名空间和资源类型定义
struct FrameKey {
    uint64_t instance, lifetime, surfaceGeneration, sceneVersion;
};
struct FrameSnapshot {
    FrameKey key;
    Viewport viewport;                 // DIP、物理像素、DPI
    std::vector<DrawCommand> commands; // 拥有数据或引用只读资源
    std::vector<HitRegion> hits;
    uint64_t processedAction;
    AnimationState animation;
};
using FramePtr = std::shared_ptr<const FrameSnapshot>;
FramePtr AcquireFrame(const Viewport&, const WindowStyle&); // UI
void SubmitLatest(FramePtr);                               // 非阻塞
void OnSubmitted(FrameKey, uint64_t presentId);             // UI
```

1. UI 读取偏好和焦点，转为值对象。宿主只在短锁内交换 `shared_ptr`。图片、向量、裁剪、多行文本和命中数据均随快照持有。
2. 只覆盖尚未开始绘制的旧快照。输入事件、状态持久化、媒体操作和动作回执仍按序处理。尺寸代次、实例生命周期过期的任务和回执直接丢弃。
3. 成功提交后，UI 按 `presentId` 单调更新 `displayed` 和命中表，沿用 `processedAction` 去重。提交回执只说明入队成功。若呈现追踪支持显示确认，单独记录显示时间。缩放期间按最后已提交视口换算命中坐标。
4. 渲染线程保留最近有效快照供本地动画重复使用。设备重建从 CPU 侧不可变资源恢复。停止时先注销调度，再异步解绑视觉树，确认后由 UI 销毁显示窗口。过期回执不能触碰已释放实例。

## 4. 窗口与呈现

### 4.1 第一版选择双窗口验证

保留当前 `WS_EX_LAYERED` 主窗口作为输入和宿主消息入口。参考已有 [固定命中区域双窗口](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp#L128)，另建一个 `WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW` 显示窗口，在桌面层紧邻主窗口下方。显示窗口只承担 DComp 内容。复用桌面层注册、伴随窗口属性和定位机制，第一版仅对可证明整个矩形都接收输入的独立 V2 样例开放。

- 主窗口以一次性低透明度遮罩维持现有拖动和命中。仅在尺寸、DPI、布局命中区或偏好变化时重建。将遮罩对颜色的影响计入截图验收。GPU 动画不刷新遮罩。
- 扩大覆盖前验证圆角、透明边缘、窗口重叠、异进程桌面图标点击、Dock、右键菜单、键盘焦点和拖动捕获。不能只凭 `WS_EX_TRANSPARENT` 或 `HTTRANSPARENT` 推断跨进程穿透正确。命中依赖逐像素透明度、`bottom`、`hitShape`、`revealBounds`、玻璃或亚克力的实例先用旧路径。
- [现有 `SyncDisplay`](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp#L148) 依赖 `displaySurface.Width()`。改成后端提供 `firstFrameReady`，新分支显式同步物理尺寸，移动仅更新位置。首帧成功后才切换主窗口遮罩和伴随窗口可见性。桌面显示切换、Win+D、锁屏、Explorer 重启和退出均同步两窗。
- `WM_PRINTCLIENT`、预览截图和 SDK `capture` 使用显式按需截图。普通包可走软件重放，粒子包在固定时刻绘制离屏纹理后异步读回，或返回已声明的静态降级图并标记后端。禁止为兼容截图维持逐帧 CPU 镜像。

### 4.2 GPU 资源与提交顺序

| 对象 | 初始配置 |
|---|---|
| D3D11 | 硬件设备，`D3D11_CREATE_DEVICE_BGRA_SUPPORT`，首版目标特性级别 11.0，失败回软件 |
| DXGI | `CreateSwapChainForComposition`，`B8G8R8A8_UNORM`，预乘 Alpha，双缓冲，单采样，`FLIP_SEQUENTIAL`，`STRETCH` |
| 帧队列 | 延迟等待对象，最大帧延迟 1。容量信号只代表可提交，另按目标频率限速 |
| Direct2D | 同一 DXGI 设备创建 `ID2D1DeviceContext`，包装当前交换链表面，按实例设置 DPI，透明文本使用灰度抗锯齿 |
| DirectComposition | 每显示窗口一个 target 和根 visual，绑定交换链。视觉树变更后 `Commit`，常规像素更新使用 `Present` |

每帧清为透明黑，按原场景顺序绘制。连续 2D 命令合并成一次 `BeginDraw / EndDraw`。遇到粒子时结束 2D 批次，解除冲突绑定，执行 D3D11 绘制与合成，恢复 2D 目标和状态后继续前景文字。禁止无条件把所有粒子移到顶层。首版不支持的嵌套裁剪或混合模式整实例回退。

首次实验采用 `Present(1, DXGI_PRESENT_DO_NOT_WAIT)`，先验证目标系统和驱动支持。遇到 `DXGI_ERROR_WAS_STILL_DRAWING` 保留最新帧并等下一次机会。若组合不受支持，记录原因并切回软件，另行对照材质引擎的 `Present(0, 0)` 测量。单个窗口不允许阻塞整组实例。

`WM_SIZE` 和 `WM_DPICHANGED` 合并到最后一个非零尺寸。解除 D2D target、RTV、SRV 和所有后缓冲引用后调用 `ResizeBuffers`，重建视图并递增代次。零尺寸暂停。响应 `WM_DISPLAYCHANGE`、休眠恢复和适配器变更时重新验证设备，旧帧不覆盖新尺寸。

### 4.3 画布与缓存

`WidgetCanvas` 保留 `Begin / Finish(WidgetBitmap&)` 供现有调用方使用，新增 GPU 目标绑定与 `EndGpuDraw`。提取共用的画刷、文字、图像和向量回放逻辑。审计 `IWICBitmap`、`ID2D1RenderTarget`、工厂和缓存的所属线程，禁止两个后端共享设备相关 COM 对象。

- 纹理按设备代次、资源内容标识、目标尺寸和采样方式缓存。保留源 PNG 或解码后的受限像素用于设备恢复，路径名称不能跨包充当唯一键。
- 静态连续图层按内容版本、变换、DPI、裁剪、透明度、主题和字体失效。仅缓存重绘成本可测且重复使用的层。快速变化的 Canvas 路径跳过长驻缓存。
- 首版建议每实例 GPU 预算 64 MiB、组件全局预算 256 MiB，包含交换链估算、解码纹理、实例缓冲和特效中间层。按实际分配尺寸计费，先释放闲置缓存，再降低特效分辨率，最后回退。记录峰值、驱逐次数与降档原因。预算待集显和多实例测试调整。

## 5. 帧调度、恢复与回滚

调度器只在场景变脏、动画到期、窗口重新可见或设备恢复时唤醒。用单调时钟计算绝对截止时间，错过的时间片不补绘。目标频率取组件请求、显示器刷新和当前质量档上限的最小值。按最早到期时间和实例轮转选择就绪窗口。等待集合超过系统单次等待容量时分组注册等待，回调只投递就绪标记。

| 状态 | 行为 |
|---|---|
| 静态、暂停 | 首帧后停止定时提交，事件或布局更新可重绘一次。暂停冻结动画时间 |
| 旧 Canvas | 保留已有 `frameRate` 与 JS 回调，按最新场景绘制。纯数据组件继续使用原订阅机制 |
| 纯粒子 | 独立原生动画标志驱动，`frameRate` 可为 0。每帧只更新常量缓冲，不为粒子发送 JS `frame` |
| 混合场景 | Rust 关键帧与 Canvas 到期时采样，GPU 独立更新粒子，同一截止时间只提交一次 |
| 隐藏、无尺寸、桌面层抑制 | 复用 `ContentVisible` 并取消 GPU 调度。隐藏期间不积压帧，恢复时更新一次状态并继续动画 |
| 过载 | 保留最新帧，先降 Bloom 分辨率，再降粒子密度，最后降目标帧率。验收固定质量时禁用自适应 |

建议新增宿主启动选项 `KONG_WIDGET_PRESENTER=software|dcomp|auto`，与现有 `KONG_WIDGET_BACKEND=vello` 分开。初始默认 `software`，`dcomp` 允许测试实例尝试新路径，`auto` 仅选择已验收组合。记录请求值、实际后端和回退原因。新选项尚不存在。

| 故障 | 处置 |
|---|---|
| 初始化、窗口注册或首帧失败 | 主 HWND 保持原软件显示，释放未完成的显示窗口，记录阶段和 HRESULT |
| `D2DERR_RECREATE_TARGET` | 丢弃当前实例目标和设备相关画刷，重建一次。检查设备移除原因 |
| `DXGI_ERROR_DEVICE_REMOVED` / `RESET` | 暂停该设备全部队列，递增设备代次，通知 UI 恢复软件画面，后台按快照重建资源 |
| 重建重复失败 | 同一设备建议 60 秒内最多尝试 2 次，超限本次会话停用该设备的硬件路径 |
| 单实例超预算、功能不覆盖 | 只降级该实例。新粒子节点显示声明的替代图，按钮、布局与状态保留 |

回退顺序为主窗口成功提交完整软件帧、隐藏伴随窗口、解绑视觉树、释放资源。主 HWND、插件进程、`slot`、订阅和状态文件保持不变。重新启用时先准备 GPU 首帧，再替换显示。紧急回滚只需将宿主默认改回 `software`，无需降级 SDK 或重装组件。

## 6. SDK 粒子节点与《冬夜序曲》

### 6.1 对外接口草案

首个原型在宿主测试场景中验证，再开放 `paint.particles` 能力。首版使用带版本的内置生成器，描述符包含种子、数量、参数和替代图。插件无需打包四万组顶点。生成器按版本固定随机序列和坐标系，便于跨机器复现。

```tsx
// 拟议语法，现有 SDK 尚不能编译
<stack class="overflow-hidden">
  <image src="assets/night.png" fit="stretch" />
  <particles
    preset="winterTree.v1"
    seed={2412}
    count={41936}
    snowCount={1070}
    rotationSpeed={0.094}
    yaw={viewAngle}
    tilt={0.062}
    burstId={wave}
    paused={paused}
    bloom={{ intensity: 1, levels: 4 }}
    fallbackImage="assets/tree0.png"
    onPress={() => setWave(n => n + 1)}
  />
</stack>
```

`count` 包含树体、光带和星顶。角度以弧度表示，角速度以弧度每秒表示。`burstId` 变化触发一次扩散，同值重放不重复触发。暂停冻结当前相位，恢复时不跳时。旋转和散开仅改常量，只有生成器、数量或种子改变才重建实例数据。现有 `onPress`、滚轮和方向键沿用宿主事件。连续拖动先在宿主内做手势捕获和相机更新，结束时一次性同步角度，处理捕获丢失、取消和桌面移动冲突。开放该行为前另加显式手势能力，未声明时保持现有拖动语义。

### 6.2 从包到 GPU

1. 在 [契约源](../kong-plugin-sdk/schema/contract.json) 添加节点与能力，更新 `v2/index.d.ts`、`jsx-runtime.d.ts`、`bridge.js`、`compile.mjs` 和包校验。运行 [生成器](../kong-plugin-sdk/v2/generate.mjs) 更新派生产物，禁止手改生成头。编译器为使用该节点的包写入 `requires`。
2. [现有握手](../native-rebuild/apps/shell/plugins/widget_host.cpp#L187) 核对 `apiVersion`、`protocol`、`renderer` 和特性。旧包继续加载。旧宿主遇到新包在安装或预检时明确提示升级。新宿主具备解析能力但 GPU 不可用时使用 `fallbackImage`。两种情况分别测试。
3. Rust 验证节点、资产引用、数值范围、预算和裁剪。新增独立版本的 FFI 描述符查询函数，命令携带类型与受限索引。保持原 `Frame` 和 `Command` 布局，C++ 在本次采样内复制描述符。同步更新命令类型校验，避免把粒子数据当作文字处理。
4. C++ 以预设版本和种子生成静态实例缓冲，使用共享单位四边形与 `DrawIndexedInstanced` 绘制。顶点阶段计算聚拢、旋转、三维投影、扩散、呼吸和大小。像素阶段计算柔边、星芒和亮度。雪花单独一批。每帧只更新相机、时间、交互和亮度常量。
5. 发光层使用 `R16G16B16A16_FLOAT`，仅对粒子执行加法混合。生成多级缩小纹理，按四个采样层级合成辉光和雪地倒影。背景、文字和控件不参与 Bloom。合成时明确线性光与输出编码，最终写预乘 BGRA8。透明边缘在黑、白和棋盘背景上核对，避免黑边和二次乘 Alpha。
6. 同一组输入固定 `time`、视角、种子、粒子数量和像素尺寸，分别从网页和原生版导出进场、稳定、散开、恢复四组图。先比几何轮廓、光度和交互时序，再开始性能比较。

初始预算建议每实例最多 4 个粒子节点，全部合计 65,536 个实例，四层 Bloom，最多一组全尺寸发光中间层同时存活。所有参数必须有限，计数是非负整数，分配前检查乘法溢出及合计字节数。禁止插件提交 HLSL、字节码、任意文件路径或设备句柄。宿主随构建产出固定着色器。后续通用形状生成器作为独立能力扩展，第一版不引入大型二进制 IPC。

## 7. 实施顺序与代码落点

每一行可单独评审、验证和撤回。新增文件名为建议，现有链接指向当前实现。

| 阶段 | 代码与交付 | 完成条件 |
|---|---|---|
| M0 · 建立基线 | 扩展 [benchmark.cpp](../native-rebuild/apps/plugin-preview/benchmark.cpp)，给 `Wait` 增加期望采样号、实际采样号、是否收到空提交、超时阶段。补可见窗口模式与分段计时 | 旧包可区分 JS 请求、采样、完成绘制、提交、显示。回放超时有诊断，可重复采集软件基线 |
| M1 · 窗口原型 | 在 `platform/windows/widget_ui/` 增加 `widget_gpu_device`、`widget_dcomp_presenter`，在 [LayerPlatform.cmake](../native-rebuild/cmake/LayerPlatform.cmake#L106) 隔离链接 `d3d11`、`dxgi`、`dcomp`、`d2d1`，接入 [窗口生命周期](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp#L94) | 单个测试窗口显示透明渐变、图片和文字。移动、缩放、隐藏、焦点、穿透和强制失败回退通过。无逐帧位图复制 |
| M2 · 旧包 GPU 回放 | 拆分 [widget_host.cpp](../native-rebuild/apps/shell/plugins/widget_host.cpp#L1035)，扩展 [WidgetWindowPorts](../native-rebuild/platform/windows/widget_ui/native_widget_window.h#L14) 与 [WidgetCanvas](../native-rebuild/platform/windows/widget_ui/widget_canvas.h)，接入 `desktop_widgets.cpp` | 同一旧 `.kong` 无需重打包即可切换后端。图片、文字、路径、渐变、裁剪、透明度、命中和截图通过对照 |
| M3 · 共享调度与恢复 | 增加 `widget_frame_scheduler`、资源缓存和设备代次。接入可见性、掉设备、跨屏和预算统计 | 多实例不会相互阻塞，静态和隐藏零持续提交，故障注入可恢复，重复创建销毁无持续增长 |
| M4 · 粒子原型 | 宿主测试场景增加 `widget_particle_renderer`、预编译 HLSL、发光层和固定时刻导图 | 41,936 + 1,070 个动态粒子实测，三维旋转、散开和 Bloom 可与网页对照，稳定动画无逐帧 JS 请求 |
| M5 · SDK 与发布 | 扩展 [SDK 契约](../kong-plugin-sdk/schema/contract.json)、[Rust 场景](../kong-render/src/retained.rs)、[FFI](../kong-render/src/ffi.rs)、[预览和基准构建](../native-rebuild/cmake/WidgetPlugins.cmake#L39)，更新 `V2.md` 与示例包 | 新旧宿主、设备不可用、包能力缺失、预览截图与正式桌面均有测试。通过第 8 节后仅对已验证组合开放 `auto` |

**首个开发任务**为 M0 和 M1 的最小闭环。先在 `KongPluginBenchmark` 建立可见的软件窗口对照，再用相同内容跑 DComp 样例。单独验证双窗口输入和 GPU 无回读。任一项失败时保持生产默认路径，优先解决窗口拓扑或测量问题。

## 8. 验收与发布门槛

### 8.1 测量方式

当前仓库已有离屏测试命令。在仓库根目录执行，`$Package` 指向本地已打包的独立 V2 样例。

```powershell
$Benchmark = '.\dist\KongdesktopWidgetSDK-1.0.0\KongPluginBenchmark.exe'
$Package = 'E:\KongdesktopWidgetSDK-1.0.0\KongdesktopWidgetSDK-1.0.0\WinterNocturne\WinterNocturne.kong'
& $Benchmark $Package 1 480 live
```

现有 [RunLive](../native-rebuild/apps/plugin-preview/benchmark.cpp#L88) 在隐藏窗口绘制，包含进场。`drawsPerSecond` 不能作为桌面显示帧率。M0 另加可见窗口采集，保留原命令行为和输出字段。

| 量 | 采集与解释 |
|---|---|
| CPU | 按相同采样区间，统计宿主和插件进程 CPU 时间增量之和。浏览器侧包含专用浏览器进程树及 GPU 进程的 CPU 时间。报告原始总量、空闲对照和每显示帧 CPU 毫秒 |
| GPU | D3D11 时间戳配合 disjoint 查询，延后多帧非阻塞读取，丢弃无效样本。跨应用使用同一套系统 GPU 跟踪，系统总占用只作背景参考 |
| 显示 | 保存窗口、交换链、QPC、场景版本和提交序号，结合 ETW 呈现跟踪核对实际显示与丢弃。软件分层窗口无法可靠归属时用编码帧标记和外部高速录制复核，缺数据标记为未验证 |
| 交互 | 输入消息到首个含该动作的显示帧，记录 P50 / P95 / P99。单独统计脚本、管道、场景采样、排队、绘制和提交耗时 |
| 资源 | 记录纹理字节、峰值工作集、句柄、设备重建、GPU→CPU 读回次数、CPU 整帧复制字节、请求数、IPC 字节和实际降档 |

同机、同屏、相同物理渲染尺寸、同刷新率、同电源模式、固定种子和画质。网页与原生分别在前台可见运行，关闭自动降分辨率，记录实际渲染目标大小。预热 10 秒，每轮 60 秒，交替执行 3 轮，保留每轮数据和中位数。首次加载和进场另测。单独记录显卡、驱动、操作系统、构建版本、包摘要与回退原因。

### 8.2 建议门槛

以下是进入试用的目标，需在 M0 复核测量噪声。未测到实际显示时不得宣称达到浏览器效率。

| 场景 | 验收条件 |
|---|---|
| 旧包同内容 A/B | 560 × 448、96 / 144 / 192 DPI。全帧 GPU 回读和 CPU 位图复制在稳定动画时均为 0。60 FPS 图片与路径样例的每显示帧 CPU 时间比软件基线下降至少 25% |
| 粒子与网页同画质 | 物理 560 × 448、1120 × 896 两档，60 Hz。每轮实际显示 ≥ 59 FPS，显示间隔 P95 ≤ 18 ms，超过 25 ms 的间隔占比 ≤ 1%。每显示帧 CPU 与 GPU 时间分别不高于浏览器同场景的 110%，需同时达标 |
| 输入与视觉 | 60 Hz 下点击到显示 P95 ≤ 50 ms。固定时刻检查树体、星顶、倒影、文字及裁剪。旧包要求布局和命中一致，抗锯齿差异单独留图评审 |
| 静态、隐藏、暂停 | 稳定后连续 30 秒无输入和数据变更，持续提交次数为 0。纯粒子稳定动画无脚本帧请求。恢复后不补绘历史帧 |
| 多实例与恢复 | 1 / 4 / 8 个混合实例持续 10 分钟，记录每实例帧间隔和资源。反复启停 100 次后无遗留窗口、等待对象或持续增长的缓存。单实例故障不终止其他实例 |
| 高刷新 | 在支持的显示器上另测 120 / 144 Hz 和跨不同刷新率屏幕移动。未测硬件明确标记，沿用旧后端可用组合 |

### 8.3 测试与灰度

- **自动化**。扩展 [画布测试](../native-rebuild/tests/unit/widget_canvas_test.cpp)、[窗口测试](../native-rebuild/tests/unit/native_widget_window_test.cpp)、[插件测试](../native-rebuild/tests/unit/widget_plugin_test.cpp) 和 [显示恢复测试](../native-rebuild/tests/unit/widget_display_restore_test.cpp)。注入首帧失败、窗口销毁后迟到的回执、尺寸变化、设备移除、预算不足和不可用的粒子资源。
- **协议**。覆盖新旧包、未知特性、超限参数、无效数字、缺失替代图、动态变更种子、重复 `burstId` 和暂停恢复。运行 `node kong-plugin-sdk/v2/generate.mjs --check`、SDK 测试与 `cargo test --manifest-path kong-render/Cargo.toml --locked`。
- **真机**。覆盖 Windows 10 / 11、集显和独显、高 DPI、多屏、远程会话、休眠唤醒、桌面图标点击、拖动缩放、Win+D、锁屏与 Explorer 重启。硬件环境不足时保留未验证标记，软件测试不能代替 GPU 验收。
- **发布**。内部强制开关 → 指定实例试用 → 已通过矩阵的组合启用 `auto`。若出现输入阻断、黑窗、资源持续增长或未恢复的设备故障，关闭对应组合。保留诊断字段 `requestedPresenter`、`actualPresenter`、`fallbackReason`、`deviceGeneration`、`lastHRESULT`，便于从日志复现。
