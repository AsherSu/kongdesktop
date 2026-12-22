# Kongdesktop 插件 GPU 优化复盘

2026-12-21 · Windows x64 Release · [总体设计与发布条件](global-widget-gpu-design.md) · [首版实验记录](native-widget-gpu-rendering-design.md) · [8 轮原始数据](assets/widget-gpu-runs.json)

**同一个旧 Canvas 包在两条路径上都稳定提交约 60 次/秒。GPU 路径把每次提交消耗的进程 CPU 时间从 8.72 ms 降到 4.17 ms，减少 52.24%。** 同样的更新频率下，CPU 每次少做约 4.56 ms 的工作。单独切换通信协议后，600 次提交的 IPC 计数字节从 6,395,675 降到 1,634,058，减少 74.45%。这两组实验控制的变量不同，收益不能相加。

普通插件升级宿主即可使用新绘制路径。旧 `draw(ctx, frame)` 回调仍会执行。只有能由宿主自行推进的内容，例如示例的原生粒子层，才可以在没有交互和数据变化时连续绘制且不请求脚本。

## 1. 原来一帧怎么画，现在一帧怎么画

这里的“原来”指 Git 基线 `eb731d0` 中默认启用的插件路径。“首版实验”指随后加入、需要手动开启的 DComp 路径。“现在”指本次工作区构建。性能对照使用同一新版可执行文件切换后端，避免把脚本运行时、包版本和传输协议的变化一起算进 GPU 收益。没有用历史可执行文件做整版性能对比。

```mermaid
flowchart TD
    A[交互、数据或脚本帧] --> B[隔离 JS 生成场景补丁]
    B --> C[宿主校验、Rust 保留场景与布局]
    T[原生关键帧或直接绑定] --> C
    C --> D[绘制列表与命中表]
    D --> E[原软件路径：UI 线程回放到 WIC 位图]
    E --> F[CopyPixels 到 WidgetBitmap]
    F --> G[复制到 DIB 并调用 UpdateLayeredWindow]
    D --> H[新 GPU 路径：只读快照交给共享渲染线程]
    P[纯粒子时钟] --> I[D3D11 实例绘制与 Bloom]
    I --> J[Direct2D 合成到交换链后缓冲]
    H --> J
    J --> K[Present 与 DirectComposition]
    K --> L[UI 线程处理回执和输入状态]
    M[窗口尺寸、形状与材质变化] --> N[按需更新输入遮罩和背景资源]
    N --> L
```

按代码定位时，第一阶段对应第 2 节，第二阶段对应第 3 节，第三、四阶段对应第 4 节，第五阶段对应第 5 节，第六阶段对应第 6 节。第 7 节说明全局接入与回退，第 8 至 10 节给出指标、验证边界和复测命令。

### 1.1 三个容易混淆的旧能力

| 基线已经具备 | 本次新增 | 能减少的工作 |
|---|---|---|
| Direct2D 向 WIC 软件位图绘制，复用部分画刷、文本布局、图片变体和矢量路径。可选 Vello 几何后端仍把结果交回位图 | Direct2D 设备上下文直接绑定 GPU 后缓冲，增加跨实例图片复用和连续静态层缓存 | CPU 栅格化、整帧像素搬运、重复绘制稳定内容 |
| Rust 保留场景、布局复用、原生关键帧采样和部分直接绑定 | 同一份场景可交给 GPU，粒子获得独立于脚本更新的渲染时钟 | 纯粒子稳态的脚本回调和场景提交，旧任意 JS 保留原语义 |
| SDK 已能生成局部场景补丁，宿主与脚本进程用文本交换 | 双方协商 KGP1 编码，利用上一条回复中的相同字节片段 | 线上传输量，解码后仍需解析和验证 JSON |

## 2. 透明窗口、材质与截图（第一阶段，A/B/C）

### 2.1 显示内容留在 GPU 上

**原来。** `WidgetHost::Draw` 在 UI 线程回放。`WidgetCanvas::Begin` 创建或复用 WIC 位图目标，`Finish` 用 `CopyPixels` 写入 CPU 像素数组。`LayeredSurface::Upload` 再把像素复制到 Windows DIB，最后 `UpdateLayeredWindow` 更新显示。复用位图分配可以省去反复申请内存的成本，每次全幅重绘仍需写入整幅像素。

**现在。** `WidgetHost::GpuFrame` 保留绘制列表、资源引用、焦点和背景参数。UI 线程提交快照，共享渲染线程在 D3D11 硬件设备上创建两张 BGRA8 预乘 Alpha 缓冲，使用 `FLIP_SEQUENTIAL` 交换链。Direct2D 直接绘制到后缓冲，DirectComposition 把交换链挂到目标窗口。常规 GPU 绘制结束时调用 `EndGpuDraw` 和非阻塞 `Present`，前景无需复制回 CPU。软件分支仍供回退使用。

**看得见的成本。** 560 × 448 × 4 = 1,003,520 字节。旧全幅路径每次两次显式复制，按 60 次/秒估算，复制的有效载荷约 **114.84 MiB/s**。宽高各翻倍，载荷约为四倍。这个估算只计两次数组复制，不含读写放大、栅格化、DWM 或材质开销，也不能直接当成硬件实测带宽。实测 CPU 降幅包含绘制、缓存、线程和呈现的共同影响。

代码入口见 [WidgetHost](../native-rebuild/apps/shell/plugins/widget_host.cpp)、[WidgetCanvas](../native-rebuild/platform/windows/widget_ui/widget_canvas.cpp)、[LayeredSurface](../native-rebuild/platform/windows/widget_ui/layered_surface.h) 和 [Surface::Draw](../native-rebuild/platform/windows/widget_ui/widget_gpu_presenter.cpp)。

### 2.2 输入区域和显示像素分开维护

**原来。** Windows 根据分层窗口的 Alpha 决定哪些位置接收输入。普通面板用很低的 Alpha 保留空白拖动区，固定命中组件还可使用伴随显示窗口。首版 GPU 实验只接受部分透明偏好且带全幅矩形背景的独立组件，复杂形状容易挡住下层窗口。

**现在。** 正式桌面把 GPU 前景挂在已有分层主窗口上，输入由单独的低透明度位图承担。首帧成功、尺寸、配置或命中几何变化时刷新遮罩。UI 线程收到提交回执后，通过实例生命周期检查更新插件命中表。Windows 决定哪个窗口接收事件，插件命中表再决定哪个节点处理事件。

| 命中模式 | 当前处理 | 保留的行为 |
|---|---|---|
| `Panel` | 依据圆角、面板边界、底部留白和展开区域生成低透明度面板。全幅矩形可覆盖方角 | 面板内部空白仍可拖动。普通透明图片不会自动把整张面板变成镂空窗口 |
| `FixedShape` | 按 `hitShape` 提供的矩形并集绘制遮罩 | 动画内容变化时，固定输入区域保持稳定 |
| `StaticAlpha` | 仅对依赖像素命中的底层组件、且绘制列表只含符合条件的稳定图片时，软件重放遮罩并把非零 Alpha 归一化 | 图片的透明区域允许穿透。快照标识变化时可重建遮罩，无需读回 GPU |
| `DynamicAlpha` | 无法稳定推导逐像素命中时，整实例回退软件 | 避免用固定矩形截获透明区的输入 |

**验证。** [窗口测试](../native-rebuild/tests/unit/widget_gpu_test.cpp) 用独立进程创建下层窗口，借助 `WindowFromPoint` 检查面板、固定区域和静态 Alpha 模式的三个采样位置。另用屏幕像素验证 GPU 前景和切回软件后旧视觉层消失。测试中的静态 Alpha 场景使用合成形状，真实镂空 PNG、鼠标捕获、跨屏拖动与完整点击链仍需扩展验证。未单独计量遮罩更新时间。

### 2.3 材质、窗口装饰和截图

| 工作 | 原来的做法 | 现在的做法 | 指标与代价 |
|---|---|---|---|
| 纯色、透明、玻璃 | 在窗口绘制流程中处理，首版 GPU 对组合有限制 | 先决定背景与材质状态，再合成插件、焦点、关闭按钮和吸附线。玻璃继续由原材质运行时负责 | 纯色切换测试通过。各材质独立耗时未测 |
| 亚克力 | `PaintAcrylic` 在绘制时准备并复用背景图 | 提取 `PrepareAcrylicImage`，UI 线程按位置、尺寸、DPI、圆角、设置和资源代次查询缓存，GPU 接收只读图片 | 背景未变可复用。移动窗口或壁纸变化可能重新生成 CPU 图片，准备失败走兼容路径 |
| 截图 | 从软件位图取像素，首版 GPU 的窗口截图可能与当前内容不同 | `WM_PRINTCLIENT` 按最近快照和粒子时间离屏重放。SDK `capture` 可指定时间，GPU 纹理复制到 staging 后按行读取 | 常规前景无需逐帧读回。一次 560 × 448 BGRA 截图含 1,003,520 字节有效像素。离屏重放不包含 DWM 最终桌面合成 |

实现见 [NativeWidgetWindow](../native-rebuild/platform/windows/widget_ui/native_widget_window.cpp)、[亚克力背景](../native-rebuild/platform/windows/material/acrylic_background.cpp) 和 [预览与截图](../native-rebuild/apps/plugin-preview/main.cpp)。

## 3. 少画重复内容（第二阶段，D/F）

### 3.1 从复用素材到复用整段绘制结果

原来可以复用 PNG 缩放结果和文字布局，但重绘时仍逐项回放。现在 `List::Group` 在绘制顺序内寻找连续、稳定的矩形、文字和包内图片。比较颜色、边界、文字、字体属性、图片身份和裁剪等输入。变化的数值、路径、渐变和复杂变换会切断分组。每个目标最多保留两组，每组至少两条操作或包含图片。

以“背景图、固定标题、动态数值、折线”为例，数值改变时，背景与标题可以保留，数值和折线重新画。缓存纹理仍按原图层顺序混合，避免把半透明文字移到错误的背景上。

| 同一稳定区段连续出现 | GPU 处理 | 验证点 |
|---|---|---|
| 首次 | 记录标识，直接绘制 | 一次性内容不分配缓存纹理 |
| 第二次 | 建立透明离屏纹理，画入区段后合成 | 多一次纹理合成，成本由后续复用摊销 |
| 第三次起 | 标识相同就直接绘制纹理 | 三次提交只执行两次原始绘制，第三次命中 |
| 标识变化、区段消失、尺寸或 DPI 变化 | 丢弃旧层或重建表面 | 防止旧字形、旧像素和错误缩放继续显示 |

`CachedLayer` 只在目标变换为单位矩阵、没有活动裁剪或效果且预算允许时使用。两层合计上限 **8 MiB**。基准结束时，旧包保留一层 1,003,520 字节，粒子示例保留两层 2,007,040 字节。缓存命中计数包含预热，可在一帧命中多次，不能除以 600 当作命中率。当前依然整帧合成，未实现按交换链后缓冲追踪脏矩形。

### 3.2 跨实例素材与绘制状态

- **包内图片。** 原本每个画布保存图片变体。现在 GPU 缓存未命中时还会查渲染线程的弱引用索引，以设备、目标尺寸、源尺寸和像素完全相同为复用条件。索引最多 128 项，各画布仍限制为 16 张包内图片、每张两种尺寸。弱引用不延长纹理寿命。首次像素比较也有 CPU 成本，索引不覆盖用户数据和媒体封面。
- **裁剪。** 原本每条带矩形裁剪的操作各压栈、出栈一次。现在相邻操作共享相同裁剪，效果或裁剪变化时结束这一批。连续 N 条符合条件的命令由 N 对裁剪操作减至 1 对，图元仍按顺序绘制。
- **纯变换。** 原本进入 `BeginEffect` 就建立 D2D 图层。现在不含多边形裁剪且透明度为 1 时，只设置并恢复矩阵。低透明度和路径裁剪保留图层语义。

这三项有代码路径和数量上界，尚无逐项开关对照。不能把整体 52.24% 分摊给单项。可进一步记录冷启动上传字节、每次绘制的裁剪栈操作数、纹理复用次数和稳态显存峰值。实现见 [PaintFrame 与 List::Group](../native-rebuild/apps/shell/plugins/widget_host.cpp) 和 [CachedLayer、PackagedImage、BeginEffect](../native-rebuild/platform/windows/widget_ui/widget_canvas.cpp)。

## 4. 谁在推动下一帧（第三、四阶段，D）

### 4.1 区分脚本更新、原生采样和 GPU 绘制

原来的宿主已按可见性、动画与数据依赖唤醒，也支持在无新 JS 提交时用 Rust 采样已有场景。旧动态 Canvas 只要每帧需要新的路径，仍会唤醒脚本、传输补丁、解析、验证和回放。把最后一步移到 GPU 可以缩短绘制成本，无法推断任意脚本下一帧会画什么。

| 插件行为 | 现在谁发起更新 | 对应观察 |
|---|---|---|
| 静态图文 | 场景、窗口或配置变化触发提交。稳定且没有活动粒子时共享线程跳过该目标 | 自动化检查 120 ms 内没有额外提交，尚未完成 30 秒空闲验收 |
| 直接绑定、关键帧、弹簧 | 沿用原生绑定和 Rust 场景采样，必要时回放更新后的快照 | 原生采样仍占用 CPU，普通动画分支仍有约 16 ms 的唤醒周期 |
| 任意 JS Canvas | 依照插件请求的帧率执行脚本，宿主推进截止时间并跳过错过的时隙 | 旧包三轮各 600 次提交均有 600 次脚本请求 |
| 纯粒子层 | 渲染服务持有最后一次粒子描述，连续推进本地时钟。暂停、隐藏时停止自主绘制 | 稳态 600 次提交，脚本请求 0、IPC 计数字节 0。启动、交互和其他活动节点仍可产生请求 |

### 4.2 43,006 个粒子如何绘制

旧插件可以用 Canvas 自己计算位置、生成路径并交给宿主。基线没有 `winterTree.v1` 节点，因此不能拿旧 Canvas 与新粒子样例直接计算同画质加速倍数。

1. **描述一次。** SDK 从 `<particles>` 声明生成 `paint.particles` 能力。Rust 检查预设、参数、子节点、包内替代图和总量。每个组件最多一个粒子叶节点，树和雪合计最多 65,536 个实例。宿主使用构建时编译的着色器，插件只提供受限参数。
2. **复用实例。** CPU 按种子生成初始位置、大小、颜色、类型、散开方向与相位。每个实例 48 字节。示例的 41,936 个树粒子和 1,070 个雪点共占 2,064,288 字节实例数据。初始化、实例参数中的种子或数量改变、相关资源重建时才重新生成。
3. **逐帧传少量参数。** 每帧更新 32 字节常量缓冲，传入尺寸、时间、散开时间、视角、倾斜、辉光与缩放。`DrawInstanced(4, count + snow, 0, 0)` 一次提交全部粒子四边形。顶点着色器计算旋转、透视、闪烁、入场和飘雪，像素着色器绘制光点并加法混合到 HDR 纹理。
4. **合成光效。** `GenerateMips` 生成多分辨率亮度图。一次全屏三角形绘制采样原图与四个模糊尺度，叠加波动倒影并做色调映射，输出预乘透明 BGRA 图层。Direct2D 按场景顺序合成背景、粒子和前景文字。粒子与 Bloom 共两次显式 D3D 绘制，另有 mip 生成和 D2D 工作。
5. **保留交互。** 宿主处理树身中央区域的拖动视角，`burstId` 改变触发散开。尺寸变化重建输出表面，实例时钟保留。隐藏后恢复不会一次性补齐隐藏时长。软件回退显示 `fallbackImage`，失去实时粒子动画。

**测量结果。** 粒子样例为 0.339 ms CPU/提交，提交率 60.002 次/秒。32 字节只指每帧更新的常量缓冲，不能代表 GPU 内部纹理读写。高分辨率下，HDR、纹理采样和光点重叠仍可能成为瓶颈。

代码入口见 [SDK 桥接](../kong-plugin-sdk/src/bridge.js)、[Rust 节点校验](../kong-render/src/lib.rs)、[保留场景校验](../kong-render/src/retained.rs)、[粒子渲染器](../native-rebuild/platform/windows/widget_ui/widget_particles.cpp)、[HLSL](../native-rebuild/platform/windows/widget_ui/widget_particles.hlsl) 和 [示例源码](../kong-plugin-sdk/examples/winter-particles/widget.tsx)。

## 5. 减少脚本进程通信（第五阶段，F）

**原来。** SDK 已能提交局部变化，但一条动态 Canvas 补丁内的重复字段名、路径结构和相同片段仍会以文本反复传输。宿主逐条读取文本并解析。旧 `.kong` 内无需了解后端如何传输这些数据。

**现在。** 宿主与运行时在握手中都支持 `patchWire=1` 才启用二进制回复。请求仍沿用原文本协议。每个实例维护私有的上一条回复字典，解码还原完全相同的字节，再进入原有 JSON 校验与场景处理。

| 环节 | 算法与约束 | 为什么这样做 |
|---|---|---|
| 编码 | 对至少 256 字节的候选回复，用上一条回复的 4 字节窗口建立 4,096 项偏移表，比较同位置及哈希候选处的真实字节 | 避免在上一条回复中做全量子串搜索。哈希碰撞只影响压缩率 |
| 分段 | 字面量每段 1 至 128 字节。引用段用 1 字节标签和 2 字节偏移引用 4 至 131 字节 | 相同字段以短引用代替。引用只读上一条回复，不能读正在生成的输出 |
| 帧与预算 | `KGP1` 加四个小端 32 位字段，共 20 字节。字段依次为序号、基准序号、正文长度、解码长度。两种正文均限制为 35,000 字节 | 无收益时发送原文正文。第 1、61、121 等条回复强制使用原文，限制字典依赖。短回复仍需承担头部成本 |
| 异常处理 | 基准不匹配时最多请求一次 `repeat-patch`，同序号返回上次回复原文。错误序号、截断、越界引用或长度不符均拒绝 | 重传不再执行 JS 事件。重传的是当前补丁原文，无法弥补缺失的历史场景事件 |
| 背压 | 场景补丁按顺序解析应用，GPU 等待时只保留最新完整绘制快照。相邻兼容裁剪合批见第 3 节 | 旧显示快照可被替换，持久化和操作回执仍由宿主处理 |

**实测。** 固定 DComp 后端，旧文本回复一轮计 6,395,675 字节，增量协议三轮中位数 1,634,058 字节。单次提交平均约 10,659 → 2,723 字节。请求数量仍为 600。编码需要扫描与比较，接收端仍解析 JSON。旧协议仅测一轮，这组数据支持传输量结论，无法确认单独开启压缩能稳定降低 CPU 用时。

实现见 [Rust 编码与重发](../kong-render/src/patch_wire.rs)、[脚本进程握手](../kong-render/src/main.rs)、[C++ 解码](../native-rebuild/apps/shell/plugins/widget_patch_wire.h) 和 [Child::Read](../native-rebuild/apps/shell/plugins/widget_host.cpp)。

## 6. 多实例共享、调度和故障恢复（第六阶段，D）

**原来。** 各实例已有工作线程与更新事件，显示侧主要在各自窗口的 UI 绘制流程中完成。首版实验增加了一个默认硬件设备和固定 60 Hz 的粒子调度。现在每个目标保留自己的交换链、时间、截止时间和最新快照，由进程内一个共享 GPU 工作线程管理，插件隔离进程和脚本更新仍各自存在。

| 情况 | 当前实现 | 优化目的或代价 |
|---|---|---|
| 多显示器 | 按窗口所在显示器查 DXGI 输出，以适配器 LUID 复用活跃硬件设备。显示器切换时可更换设备 | 避免同一适配器为每个窗口重复建设备。跨适配器切换尚无实机对照 |
| 目标就绪 | 选择最早截止的可见目标，选中后轮转。静态无变化、暂停且无更新、隐藏或失败的目标跳过 | 减少空转与饥饿。共享线程仍需串行处理各目标的命令 |
| 粒子定时 | 使用单调时钟、唤醒事件和高精度等待计时器。读取显示刷新率，缺失时用 60 Hz，目标限制在 24 至 144 Hz。单步时间增量最多 120 ms | 避免长时间阻塞后一次性跳变。该节奏用于自主粒子调度，旧 Canvas 仍按脚本节奏更新 |
| 后缓冲拥堵 | 最大帧延迟设为 1，零等待检查交换链，`Present(0, DXGI_PRESENT_DO_NOT_WAIT)`。暂不可用时延后约 2 ms，持续约 2 秒进入失败处理 | 不在一个交换链上阻塞其他实例。UI 通知可合并，回执次数可能少于提交数 |
| 重建与回退 | 尺寸或 DPI 变化提升表面代次，过滤旧代次结果。设备移除影响共享该设备的目标。可恢复错误延后约 100 ms 重试，单目标 60 秒内限制重复恢复 | 重建失败转软件，避免每帧反复初始化。真实设备移除和休眠恢复仍待验收 |

### 6.1 显存预算怎么算

`WidgetGpuPresenter::Submit` 以物理像素估算。令 `P = 窗口宽 × 高`，`Q = 粒子层宽 × 高`，粒子层每边按 DPI 转为像素并限制在 1 至 2048。`N` 为粒子总数。

```text
双后缓冲预留       = 8 × P
两张静态层预留     = min(8 × P, 8 MiB)
粒子额外预留       = 16 × Q + 48 × N    （无粒子时为 0）
目标预留字节       = 以上三项之和
```

560 × 448 的普通实例预留 **4,014,080 字节**。同尺寸的全幅粒子层增加 4,014,080 字节中间纹理估算和 2,064,288 字节实例数据，总计 **10,092,448 字节**。单目标超过 64 MiB 或活跃目标估算总和超过 256 MiB 时拒绝新增提交，交由上层回退。`reservedBytes` 是准入估算，未覆盖全部驱动分配、图片、画刷和临时图层。`cacheBytes` 反映当时已建立的静态层，预算公式已经预留这部分，不能再加一次。

代码入口见 [WidgetGpuPresenter::Service、Submit 与 Capture](../native-rebuild/platform/windows/widget_ui/widget_gpu_presenter.cpp) 和 [显示刷新率策略](../native-rebuild/platform/windows/widget_ui/widget_render_policy.h)。

## 7. 哪些插件实际走 GPU（A/E）

| 入口 | 原来 | 现在 | 如何确认 |
|---|---|---|---|
| 独立桌面组件 | 默认软件回放，首版实验要求手动启用并检查矩形 | 支持生成场景快照的组件默认尝试 GPU，包括已有可解码命令 | 插件中心运行诊断查看 `gpu-dcomp`、`gpu-acrylic` 或软件原因 |
| 性能扩展 | 在性能窗口的软件绘制回调中绘制插件 | 有插件场景时接入同一窗口 GPU 流程，无可用插件时保留原生性能视图 | 查看扩展宿主的路径日志。不能据此认定所有内置系统视图都使用 GPU |
| Dock、灵动岛 | 子组件先固定以 192 DPI 生成 CPU 位图，再由父画布缩放贴图 | `PluginView` 携带只读场景和延迟位图回调。每个父窗口在一个透明 GPU 前景中按目标 DPI、槽位、缩放、偏移与透明度绘制多个子场景 | `mixed-container` 表示插件前景由 GPU 合成。父窗口材质、其他控件和输入仍使用原画布 |
| 预览与导出 | 默认从软件画布取图 | 实时预览优先硬件，导出可固定时间离屏读取。导出前仍可做软件测量以保留布局报告 | 使用 `dcomp` 导出时 GPU 捕获失败会报错。`auto` 捕获失败可沿用软件结果 |

以 216 × 144 DIP 的展开卡片为例，原来的 192 DPI 中间位图为 432 × 288 × 4 = 497,664 字节。GPU 槽位直接回放可省去这张子位图的常规生成。父窗口仍有自己的位图和交换链，不能按该数字推算整个进程节省的内存。Dock 倒影、拖动、灵动岛部分过渡、同一容器的额外粒子层或设备失败会使用兼容位图。主题槽只提供样式参数。

### 7.1 路径异常时怎么查

1. 先看 `requestedMode` 与 `actualPath`。未设置或 `auto` 时优先硬件，`software` 强制软件，`dcomp` 用于诊断。实时窗口遇到故障仍可回退。`KONG_WIDGET_PATCH_WIRE=0` 只切换传输协议。
2. `software-forced` 检查环境变量。`software-no-scene` 检查首帧和脚本错误。`software-dynamic-alpha`、`software-container`、`software-acrylic` 分别检查输入、容器状态和背景准备。
3. `software-budget` 查看尺寸、DPI、实例数与粒子数量。`software-device` 查看 HRESULT、适配器和显示器变化。容器统计记录最近一次上报的路径，多个窗口镜像可能存在差异。
4. 已使用 GPU 但 CPU 仍高时，对照脚本请求数、`ipcBytes`、`cacheHits` 和 `cacheBytes`。旧 Canvas 持续执行 JS 时，优先检查每次回调生成的命令量。若截图频繁，再检查 `readbackBytes`，该计数只覆盖桌面窗口显式截图读回。

代码入口见 [桌面实例](../native-rebuild/apps/shell/plugins/desktop_widgets.cpp)、[性能扩展](../native-rebuild/apps/shell/performance_session.cpp)、[嵌入宿主](../native-rebuild/apps/shell/plugins/embedded_widget_host.cpp)、[容器合成器](../native-rebuild/platform/windows/widget_ui/plugin_compositor.h)、[Dock](../native-rebuild/platform/windows/dock/dock_window.cpp)、[灵动岛](../native-rebuild/platform/windows/dynamic_island/island_window.cpp) 和 [插件中心](../native-rebuild/ui/plugin-center.js)。

## 8. 对照实验与指标口径

[基准工具 `RunVisible`](../native-rebuild/apps/plugin-preview/benchmark.cpp) 使用单实例、560 × 448 物理像素、96 DPI 和 60 Hz 显示器，硬件为 RX 6750 GRE 10GB。每轮预热 3 秒，记录 600 次成功提交，约 10 秒。前六轮交替安排软件和 GPU，两组使用同一旧包、同样的二进制协议。第七轮仅关闭二进制协议。第八轮切换到粒子示例。

| 原始顺序 | 包与后端 | CPU ms/提交 | 绘制提交 P95 ms | 通知间隔 P95 ms | 提交/秒 | IPC 字节 |
|---:|---|---:|---:|---:|---:|---:|
| 1 | 旧包 GPU | 4.167 | 0.9858 | 17.8781 | 59.994 | 1,636,584 |
| 2 | 旧包软件 | 9.271 | 1.8292 | 18.1872 | 60.001 | 1,636,279 |
| 3 | 旧包软件 | 8.724 | 1.9998 | 18.2842 | 60.000 | 1,638,147 |
| 4 | 旧包 GPU | 4.063 | 0.9793 | 17.8145 | 59.998 | 1,634,058 |
| 5 | 旧包 GPU | 4.609 | 1.0071 | 18.3906 | 60.000 | 1,632,033 |
| 6 | 旧包软件 | 7.917 | 1.7628 | 17.8398 | 60.001 | 1,636,266 |
| 7 | 旧包 GPU，文本协议 | 4.375 | 0.8447 | 17.7974 | 59.999 | 6,395,675 |
| 8 | 粒子 GPU | 0.339 | 0.6049 | 17.1325 | 60.002 | 0 |

**计算方法。** 先逐轮计算，再对每项指标分别取三轮中位数。P95 取排序后第 `ceil(0.95 × 样本数)` 项。下表用未四舍五入的 [JSON 原始值](assets/widget-gpu-runs.json) 计算，未把三轮所有帧混成一组。

| 指标 | 数据来源和计算 | 可得结论 |
|---|---|---|
| `cpuMsPerSubmission` | 基准进程与脚本子进程的用户态和内核态 CPU 时间增量之和，除以成功提交数 | `1 − 4.166667 / 8.723958 = 52.24%`。两组脚本请求相同。该值可跨线程累加，不是墙钟帧长或系统 CPU 占用率 |
| `drawSubmitP95Ms` | 软件从 `Paint` 到分层提交返回，GPU 从渲染工作线程开始处理到 `Present` 返回。两者计时范围不同 | 1.8292 → 0.9858 ms，观察值下降 46.11%。GPU 侧未涵盖 UI 快照构建和排队，不代表 GPU 执行提速 46.11% |
| `notifyP95Ms` | UI 线程看到相邻完成通知的间隔，多个通知可能合并 | 18.1872 → 17.8781 ms，两组轮次存在重叠。不能从中推出输入延迟或显示帧间隔 |
| `submissionsPerSecond` | 成功提交增量除以采样秒数 | 两组都约 60。在当前负载与刷新节奏下，收益主要表现为单位工作成本降低 |
| `ipcBytes`、`decodedBytes`、`binaryPackets` | 宿主累计请求和回复的应用层计数字节、解码后的回复字节和二进制回复数。未统计全部系统管道开销 | `1 − 1,634,058 / 6,395,675 = 74.45%`。两组解码后回复均约 635 万字节，传输压缩不改变绘制工作量 |
| `cacheHits`、`cacheBytes`、`reservedBytes` | 当前表面的累计命中、当前静态层字节和提交前预算估算 | 可以定位缓存是否在复用。表面重建会重置相关计数，不能据此推算全进程实际显存 |
| `displayedFrames` | 8 轮均为 `null` | 尚未采集实际显示、丢帧、GPU 时间、功耗和用户点击到屏幕变化的延迟 |

**范围。** 基准中的 `dcomp` 直接向 `WS_EX_NOREDIRECTIONBITMAP` 测试窗口提交。正式桌面使用分层 HWND 加输入遮罩，另有材质、窗口管理和其他组件开销。上述结果只覆盖指定基准，不能直接外推为整个桌面、全部插件或同画质浏览器对比结果。

## 9. 哪些得到验证，哪些还需要测

| 项目 | 已有证据 | 仍需补充 |
|---|---|---|
| 窗口与画布 | 6 项定向原生测试通过。屏幕取样、回退、命中、静态层失效、超预算拒绝有专门断言 | 真实玻璃与亚克力切换、透明图片边缘和交互全过程 |
| 嵌入式窗口 | 真实 Dock 图标、灵动岛紧凑区、展开卡片、通知区均收到 GPU 回执。完整 Dock 测试首次在启动台透明命中处失败，单独复跑通过 | 原容器夹具缺少 `kong-plugins/apple-weather/manifest.json` 等文件。回执覆盖不能替代旧包端到端测试 |
| 可见性与并发 | GPU 测试覆盖隐藏、暂停、静态短窗口。压力开关累计 7 轮 × 16 个窗口，112 次创建和销毁 | 30 秒静止无重复提交、1/4/8/16 实例各类负载、至少 30 分钟连续运行、显存回落、设备移除、跨屏和睡眠恢复 |
| 示例与协议 | 9 个示例 × 3 种 DPI 成功生成 27 张 GPU 截图。Rust 26 项通过，包含增量往返。C++ 覆盖错序、非法基准、越界、截断和拒绝后的状态 | 逐像素或容差图对照、真实故障重传和不同硬件组合 |
| 工具链 | SDK 30 项通过、12 项失败，失败名称与基线一致。插件中心相关 UI 测试 6 项通过、2 项跳过 | 修复缺失样例与基线问题后重新执行全部测试 |

[发布门槛](global-widget-gpu-design.md) 要求更长的采样、实际显示帧和响应延迟。当前数据支持短时提交成本、协议字节和功能路径结论。评估浏览器同画质性能时，应固定物理分辨率、内容、动画时间与画质，同时采集两端实际显示和 GPU 时间。

## 10. 如何复测

在仓库根目录运行 PowerShell。需要已经构建的 Release 宿主和相同的测试包。旧包源自本机临时目录，未随文档分发。校验失败时应保留新的样本名和摘要，避免把重新打包的文件计作原样本。若只需核对本文数字，可直接读取随文档保存的原始 JSON。

```powershell
$b = (Resolve-Path 'build-artifacts/native-rebuild/release').Path
$bench = Join-Path $b 'KongPluginBenchmark.exe'
$old = Join-Path $env:TEMP 'KongNocturne-01a29851/steady60.kong'
$snow = Join-Path $b 'WinterParticles.kong'
if ((Get-FileHash -LiteralPath $old -Algorithm SHA256).Hash -ne '9C6AD693DED74A830E12A9135BD2EFB35735FE03662B59084868D7AF4BAB31CF') { throw '旧包摘要不符' }
if ((Get-FileHash -LiteralPath $snow -Algorithm SHA256).Hash -ne '3265C9CA1F35AF0B5F793A1712DDE887D186B118229B11C1D956515389795D80') { throw '粒子包摘要不符' }
$previousMode = $env:KONG_WIDGET_PRESENTER
$previousWire = $env:KONG_WIDGET_PATCH_WIRE
try {
    $env:KONG_WIDGET_PRESENTER = 'auto'
    $runs = foreach ($scenario in 'auto','layered','layered','auto','auto','layered','old-wire','snow') {
        $env:KONG_WIDGET_PATCH_WIRE = if ($scenario -eq 'old-wire') { '0' } else { '1' }
        $file = if ($scenario -eq 'snow') { $snow } else { $old }
        $mode = if ($scenario -eq 'layered') { 'layered' } else { 'auto' }
        $sample = & $bench $file 1 600 $mode | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0 -or !$sample) { throw "基准未完成 $scenario" }
        if ($mode -eq 'auto' -and $sample.mode -ne 'dcomp') { throw "实际已回退 $scenario" }
        if ($scenario -eq 'auto' -and !$sample.binaryPackets) { throw '未协商二进制协议' }
        [pscustomobject]@{scenario=$scenario; sample=$sample}
    }
    $runs | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $b 'global-runs-retest.json') -Encoding utf8
} finally {
    $env:KONG_WIDGET_PRESENTER = $previousMode
    $env:KONG_WIDGET_PATCH_WIRE = $previousWire
}
```

静态组件不会持续产生 600 次提交，应改用 `static`、`hidden` 或定向测试。若要给缓存、批处理和硬件路径分别归因，需要在同一场景中一次只改变一个因素，分别测量上传字节、缓存构建次数、裁剪操作数、CPU 时间和实际显示帧。现有数据没有把这些收益拆开。
