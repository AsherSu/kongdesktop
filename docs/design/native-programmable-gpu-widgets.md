# 原生可编程 GPU 组件落地设计

## 1. 决策摘要

| 项目 | 决策 |
| --- | --- |
| 代码基线 | 2026-12-21，提交 `5143b64515c9`，结合当前工作区源码 |
| 交付形态 | 保留 `.kong`、TSX 和 QuickJS 脚本宿主，新增通用 `gpuScene` 节点 |
| 渲染后端 | 复用现有 D3D11、DXGI、DirectComposition 和共享渲染线程 |
| 插件自由度 | 插件提供几何、实例数据、材质表达式、动画和后处理组合 |
| 宿主边界 | 资源、校验、编译、GPU 执行、输入、调度、合成和诊断 |
| 首版业务验证 | 粒子圣诞树和一个无关的动态网格场景 |
| 排除项 | WebView、Three.js 运行时、逐业务预设、插件原生 DLL |
| 当前状态 | 设计草案，未新增运行时能力，未进行新方案性能实测 |

开发应在仓库的 `kong-plugin-sdk/`、`kong-render/` 和 `native-rebuild/` 中进行。用户当前打开的 `build-artifacts/ci-release-full-2ea55a3/...` 是已生成 SDK 副本，直接修改它无法完成宿主、协议和发布链升级。

本方案承接现有[全局 GPU 方案](../global-widget-gpu-design.md)和[优化复盘](../widget-gpu-optimization-report.md)。已有成果解决了原生呈现和普通绘制回放。此次扩展的核心是让插件编程定义 GPU 内容。

## 2. 现状核查

以下均为此次实际阅读的源码行为。

| 已有基础或限制 | 依据 | 对方案的影响 |
| --- | --- | --- |
| TSX 经 esbuild 编译，在 QuickJS 中运行 | [compile.mjs](../../kong-plugin-sdk/src/compile.mjs)、[main.rs](../../kong-render/src/main.rs) | 继续使用现有编程模型和权限边界 |
| QuickJS 内存上限 12 MiB，加载执行期限 100 ms，事件执行期限 30 ms | [main.rs](../../kong-render/src/main.rs) | 大型几何生成不能放进组件挂载回调 |
| 脚本子进程使用 Job Object，进程内存上限 96 MiB | [widget_host.cpp](../../native-rebuild/apps/shell/plugins/widget_host.cpp) | 不为 GPU 扩展直接扩大所有脚本配额 |
| `.kong` 当前是 JSON 文档，包上限 1 MiB | [widget_catalog.h](../../native-rebuild/apps/shell/plugins/widget_catalog.h)、[widget_catalog.cpp](../../native-rebuild/apps/shell/plugins/widget_catalog.cpp) | 保留容器形式，为新资源显式扩容并增加专项限额 |
| PNG 资源有独立路径、数量、大小和解码校验 | [assets.mjs](../../kong-plugin-sdk/src/assets.mjs)、[assets.rs](../../kong-render/src/assets.rs) | 复用思路，GPU 缓冲使用独立资源类型 |
| 场景提交上限 35,000 字节 | [retained.rs](../../kong-render/src/retained.rs)、[ffi.rs](../../kong-render/src/ffi.rs) | 大数组不得进入场景补丁 |
| KGP1 是小型 JSON 补丁的字节压缩，仍有 35,000 字节展开上限 | [patch_wire.rs](../../kong-render/src/patch_wire.rs)、[widget_patch_wire.h](../../native-rebuild/apps/shell/plugins/widget_patch_wire.h) | 不将 KGP1 改造成几何流 |
| 当前粒子描述只有 `winterTree.v1` | [bridge.js](../../kong-plugin-sdk/src/bridge.js)、[lib.rs](../../kong-render/src/lib.rs) | 新节点独立扩展，原预设保持原样 |
| 同一适配器的多个窗口复用 D3D11 设备，共享工作线程，各自有交换链 | [widget_gpu_presenter.cpp](../../native-rebuild/platform/windows/widget_ui/widget_gpu_presenter.cpp) | 沿用现有设备、线程、等待和恢复机制 |
| 连续调度条件直接依赖 `frame.particles` | 同上 | 泛化动画来源，否则新场景只会画第一帧 |
| 现有 GPU 预算是估算，单槽位 64 MiB，总量 256 MiB | 同上 | 沿用 admission 思路，改成资源级核算 |
| 输入已存在 DIP 换算、命中、拖动候选和粒子旋转捷径 | [widget_host.cpp](../../native-rebuild/apps/shell/plugins/widget_host.cpp) | 扩展本地 GPU 输入，避免每次移动都调用脚本 |
| 公开 `capture` 输出套底色，PNG 编码把 Alpha 设为 255 | [preview.mjs](../../kong-plugin-sdk/src/preview.mjs)、[预览入口](../../native-rebuild/apps/plugin-preview/main.cpp) | 新增透明截图测试，否则无法验收透明边缘 |
| Vello 实验路径绘制后复制到 CPU，并等待映射 | [gpu/src/lib.rs](../../kong-render/gpu/src/lib.rs) | 本次不采用该路径承载连续三维场景 |

## 3. 首版范围

首版提供一个通用 GPU 场景节点。节点内部允许多个绘制批次，共用相机、深度和后处理输出。组件仍可以在节点前后放置普通原生 UI。

首版覆盖：

- 静态顶点、索引、实例缓冲和包内 PNG 纹理。
- 三角网格与实例化 billboard。
- 正交和透视投影、模型变换、法线及简单光照。
- 类型化材质表达式，包括顶点位置、片元颜色、透明度和发光输出。
- 时间、局部指针、用户 uniform 和可中断的参数动画。
- 离屏目标、降采样、有限采样的模糊、颜色组合、色调映射。
- 静态/连续渲染、暂停恢复、确定性时间回放。

每个组件首版最多一个 `gpuScene`，其中允许多个通用 draw/pass。该限制减少与现有单粒子图层和容器合成的交叉复杂度，不限制一个场景中同时出现树、挂饰、雪和其他对象。

首版不允许同一组件同时声明 `gpuScene` 和旧 `particles`。插件可以把需要的全部图形放进通用节点。旧组件和旧预设不受影响。

首版先验收独立桌面组件。Dock 和灵动岛的 `PluginCompositor` 目前只支持一个特定粒子输出，需在后续批次接入通用图层；未接入前明确显示回退图，不静默声称完整支持。

暂不实现任意计算着色器、运行期大块缓冲上传、骨骼动画和完整 glTF 加载。粒子圣诞树的解析运动和挂饰网格不依赖这些能力。

## 4. 目标链路

```text
开发者生成 render/*.bin 和材质表达式
                  ↓
SDK pack 读取、校验、打包 GPU 资源
                  ↓
WidgetCatalog 校验包和资源
   ├── 精简脚本包 → 原有 QuickJS 子进程
   └── 不可变资源目录 → 原生 Renderer
                                ↑
TSX gpuScene → 小型场景补丁 → Rust 校验/布局
                                ↓
WidgetHost::GpuFrame
  场景引用、uniform、输入快照、时钟
                                ↓
现有共享 GPU 服务
  几何、实例、材质、后处理
                                ↓
离屏 BGRA 预乘图层 → WidgetCanvas 顺序合成
                                ↓
现有 DXGI 交换链 → DirectComposition
```

每帧只更新固定大小的常量数据。几何和实例属性按内容版本上传，正常播放无逐粒子 JSON、无整帧 CPU 回读。

## 5. SDK 和包资源

### 5.1 开发目录

```text
my-widget/
  manifest.json
  widget.tsx
  src/
    interaction.ts
  render/
    main.json
    particles.bin
    ornament-vertices.bin
    ornament-indices.bin
  assets/
    fallback.png
  tools/
    generate.mjs
```

`tools/generate.mjs` 由开发者显式执行，用来生成数据文件；`pack` 不自动执行插件提供的脚本或构建钩子。初版附带官方数据生成工具函数，降低开发者手写二进制布局的成本。

`render/main.json` 描述 buffers、attribute layouts、materials、draws、passes 和 uniform schema。资源路径必须是包内规范路径，描述引用采用资源 ID，不能引用本机路径或网络。

### 5.2 拟议 TSX 接口

以下为草案，不能在当前 SDK 直接执行。

```tsx
import { widget, useState } from '@kong/widget'

export default widget(
  { size: [480, 600], material: { type: 'none', fallback: '#00000000' } },
  () => {
    const [expanded, setExpanded] = useState(false)
    return (
      <gpuScene
        source="main"
        uniforms={{ expansion: expanded ? 1 : 0 }}
        transitions={{
          expansion: {
            durationMs: expanded ? 1400 : 2100,
            easing: 'easeInOutCubic',
          },
        }}
        input={{ pointer: true }}
        fps={60}
        fallbackImage="assets/fallback.png"
        onPress={() => setExpanded(v => !v)}
      />
    )
  },
)
```

`expansion` 是插件自己声明的 uniform，宿主不赋予它“圣诞树散开”的含义。节点不接受逐帧 draw 回调。材质和资源由 `source` 指向，状态变化只提交小型 uniform 更新。

参数上限、类型和默认值放在资源 uniform schema 中。宿主根据 schema 拒绝未知参数、类型错误和非有限数值。

### 5.3 包格式和能力协商

保留 `apiVersion: 2` 和 `entry: widget.tsx`，新增可选顶层 `gpu` 资源段。新增能力名拟为：

- `paint.gpuScene`
- `package.gpuResources`
- `gpu.materialGraph`
- `gpu.postprocess`

能力名使用当前生成器接受的字母与点，不使用带数字后缀的能力名。资源段独立使用 `version: 1`。

新宿主同时接受旧包和新包。新包在旧宿主中通过 `requires` 明确拒绝。Rust、C++、SDK 和预览工具必须同批发布。

GPU 资源段含描述 JSON 和 Base64 编码的二进制载荷，保持现有 `.kong` JSON 存储和安装原子替换路径。内容摘要覆盖每份描述和原始字节，沿用现有完整性校验语义；摘要不构成发布者认证。

### 5.4 数据与控制分开

不提高场景补丁的 35,000 字节上限，不改变 KGP1 的含义。

首次加载时，原生侧解析和持有 GPU 大资源。QuickJS 接收脚本、原有运行信息及精简 `gpuCatalog`，后者只包含场景 ID 和参数 schema。新资源段的 Base64 字符串不进入脚本子进程。

`cli.mjs check` 也必须使用同样的精简启动包，不能继续把大资源随整包直接写入 `KongPluginHost.exe`。静态资源合法性在 SDK 和原生验证入口独立检查。

Rust retained renderer 获得相同的资源元数据注册表，验证节点引用和 uniform 类型。GPU 二进制由 Rust 新资源校验模块在原生加载侧解析，经受限 FFI 回调复制为 C++ 拥有的数据，不跨线程保存借用指针。

包内容更新时资源版本变化，原子切换到新场景；失败保留旧场景。仅改变 uniform 不重新解析包、不重建缓冲或管线。

## 6. 资源协议及初始限额

以下为建议起点，需要通过样例校准，并集中定义在 SDK schema 与原生共享合同中。

| 项目 | 首版建议 |
| --- | --- |
| 普通旧包 | 保持 1 MiB 上限 |
| 含 GPU 资源的新包 | 序列化总量上限 8 MiB |
| GPU buffer 原始数据合计 | 4 MiB |
| Buffer 数量 | 32 |
| 实例总数 | 65,536 |
| 单场景几何三角形工作量 | 每帧 100,000，按实例数展开计数；全屏后处理另按 pass 和像素预算 |
| Draw 数量 | 32 |
| Pass 数量 | 16，整图无环 |
| 材质程序数量 | 8 |
| 单材质表达式节点 | 256，类型与复杂度双重校验 |
| 单次 GPU 场景参数更新 | 4 KiB，仍纳入整份场景补丁上限 |
| 连续渲染 | 默认 60 FPS，允许显式降档 |

8 MiB 是文件读取的硬上限。读入后先校验能力和资源段，旧包仍按原来的 1 MiB 条件拒绝超限。同步修改安装、目录扫描、恢复、预览、CLI 读取和精简脚本包生成，避免某条路径仍提前按 1 MiB 截断。

以上图元、实例和像素成本按本帧所有 draw/pass 合计计算，不能把单次 draw 的上限重复使用。实际吞吐仍依赖着色复杂度和设备，不以图元数保证帧率。

几何数据类型首版固定为 `f32`、`u16`、`u32`，明确小端布局。校验 stride、offset、count、元素类型、字节长度、索引范围、浮点有限性及乘加溢出。对 UV、颜色等语义按声明范围校验。

插件脚本生成大型 Array 并 JSON 序列化的路线不进入首版。运行期几何更新可以后续通过单独版本化的分块数据通道实现，保持与 KGP1 分离。

## 7. 可编程材质

### 7.1 表达能力

材质以扁平、类型化的 DAG 表示，插件定义：

- 顶点位置、法线、UV，以及实例属性读取。
- 数学运算、向量操作、矩阵运算、三角函数、平滑插值。
- 时间、指针、视口和用户 uniform。
- 纹理采样、基础灯光、颜色、Alpha 和 emission。

首版不接受任意 HLSL 字符串、include、自定义入口或无限循环。图的运算节点通用，不增加 tree、galaxy、snow 专用指令。

类型校验后进行公共子表达式合并，避免 DAG 转码成指数规模的文本。以代码规模、采样次数、依赖深度和估计执行成本共同限额。安全算子明确零除、零向量归一化和越界采样行为。

### 7.2 编译和缓存

新增一个短生命周期工具 `KongGpuCompiler.exe`，仅编译经过校验的材质图，由宿主启动。它不为每个组件常驻，也不加入插件自己的子进程 Job。

Rust 校验产生规范 IR，工具根据封闭模板生成 HLSL，调用系统编译接口产生当前后端字节码。发布时明确包含所需编译运行库。首版固定模板可继续使用已有 fxc 构建流程。

编译工具与 UI、渲染线程分离，使用隐藏窗口、独立工作目录、无 include 回调、时间和内存边界。失败返回有界诊断，不阻塞当前有效场景。字节码返回后再次核对编译器版本、程序身份和资源绑定。

设备相关管线缓存在共享 GPU 服务中。缓存键包含规范图摘要、编译器版本、顶点布局、shader stage 及渲染状态。插件包不能直接提交外部编译的 DXBC。首版可只使用内存缓存，避免引入磁盘缓存信任和失效问题。

这层约束减少资源滥用，不能保证恶意 GPU 工作负载对驱动绝对无影响。真实资源消耗需持续监控并能够停用实例。

## 8. GPU 场景接入

### 8.1 新节点和绘制命令

Rust `Kind` 新增显式名称 `gpuScene`。场景字段只保存 source ID、uniform、过渡参数、fps、输入选项和回退图。

保留旧绘制类型。拟分配新命令类型 `8` 表示通用 GPU 图层，正式实现时通过共享定义和测试固定编号。FFI command 继续传小型场景描述；资源数据通过单独加载接口注册。

`WidgetHost::Renderer::Sample` 将命令解析为拥有资源引用的 `GpuSceneSnapshot`。资源在加载时校验一次，动态参数在每次提交时校验。

### 8.2 新平台类

拟新增：

```text
platform/windows/widget_ui/
  widget_gpu_scene.h/.cpp
  widget_gpu_resources.h/.cpp
  widget_gpu_material.h/.cpp
  widget_gpu_postprocess.h/.cpp
```

`WidgetGpuSceneRenderer` 管理场景局部状态、深度、离屏目标和绘制顺序。`Device` 持有跨实例只读资源和管线缓存。`Surface` 持有当前窗口的输出资源。

继续在现有共享渲染线程创建、使用和销毁 D3D 对象。插件不获得设备或本机资源句柄。

`WidgetCanvas` 增加通用 GPU 图层输入与绘制入口，类似现有 `DrawParticles`。三维通道完成后输出 GPU 上的 BGRA 图层，作为命令 8 参与普通 UI 的顺序、裁剪和透明度合成，不能插入 CPU 位图往返。

### 8.3 调度泛化

`WidgetGpuFrame` 新增通用动画需求描述，例如 `continuous`、`targetHz` 和 GPU 场景快照。将 `Service::Run` 中依赖 `particles` 的条件替换为统一动画判定。

现有粒子预设通过适配逻辑提供相同判定，保持行为。静态 `gpuScene` 不请求重复提交；参数过渡期间自动保持动画，过渡结束后按场景声明休眠。

场景时钟和 uniform 过渡状态独立于交换链尺寸代次。DPI 改变或设备恢复重建纹理时，不重启动画、不丢失形态目标。

## 9. 输入和可中断动画

`WidgetHost::Pointer` 已经拿到 DIP 坐标。新增通用 GPU 输入状态，包含目标节点、局部位置、inside、按钮状态和单调更新序号。

使用最后已接受场景的矩阵和裁剪计算局部坐标，不命中尚未显示的布局。不可逆矩阵使该节点暂时不参与输入。

鼠标移动更新一个覆盖式最新状态槽位，不逐个排队，不默认触发 QuickJS。渲染线程下一帧读取该快照作为 uniform。原有按下、释放、点击和键盘回调保留脚本路径。

插件如确实需要脚本级移动回调，后续另加限频能力。首版局部扰动直接由材质表达式完成。

uniform 过渡在宿主保留当前值、速度、目标和起止时间。改变目标时从当前采样值开始，使用有界的可重定向插值，避免从上一个端点重播。平滑反向需要测试速度连续性和边界，不能只替换目标再重置进度。

指针进入时吸附、离开时衰减等行为由插件通过通用表达式和参数声明组合。宿主不识别“粒子排斥”。

窗口输入继续复用现有低频遮罩。第一批提供插件声明的稳定命中多边形或矩形集合。真实逐像素动态穿透保留现有软件回退，不新增每帧 GPU Alpha 回读。

## 10. 后处理与透明合成

场景内部绘制顺序：

1. 不透明网格写颜色、深度和可选发光。
2. 半透明网格按插件声明的批次顺序处理；首版不宣称支持任意相交透明物体的精确排序。
3. 发光 billboard 使用指定混合，执行深度测试和必要的软化。
4. 插件定义无环的后处理图，调用通用降采样、模糊、采样组合和色调映射。
5. 最终转换为与现有合成链一致的 BGRA8 预乘 Alpha 图层。

HDR、Bloom 和 Alpha 分开定义。色彩运算在线性空间进行。发光 halo 必须对最终覆盖率产生贡献，避免 RGB 非零、Alpha 为零。色调映射后的 RGB 与预乘 Alpha 保持一致。

后处理允许不同分辨率。纹理生命周期分析复用不重叠的中间目标，不为每个 pass 永久分配一张全尺寸纹理。

命中模式、材质底色和视觉 Alpha 分开验收，不把低透明输入遮罩误判为 GPU 输出背景。

## 11. 内存设计

### 11.1 保留现有进程模型

不增加浏览器或常驻 GPU 编译进程。原有每实例 QuickJS 子进程暂不合并；合并属于另外的隔离和资源调度项目。

已有脚本内存限制和 Job 上限保持原值。真正需要节省的是大资源副本、无效上传、全尺寸中间纹理及重复编译。

### 11.2 避免大包按实例复制

当前 `Package.bytes` 是字符串，实例复制 Package 会复制包字节。GPU 新包扩大后，应改为共享不可变 `PackagePayload`，至少包含：

- 完整序列化内容，供安装、恢复和一致性比较。
- 精简脚本启动内容。
- GPU 资源目录和解码后只读 buffers。
- 内容版本身份。

`desktop_widgets.cpp`、`embedded_widget_host.cpp`、`plugin_installer.cpp` 和 `widget_host.cpp` 同步改用 const 引用/共享身份。不能只共享解码 buffer 却保留多份 Base64 包。

Rust 校验过程中的临时解码数据、JSON DOM 及时释放。设备恢复所需的 CPU 原始数据保留一份，共享给相同资源版本。

### 11.3 预算与测量

沿用当前单槽位 64 MiB、总量 256 MiB 的初始 GPU admission 门槛，并替换粗略公式为按实际资源描述计算的账本。

核算项包括 swap buffers、颜色/深度目标、所有 mip、后处理中间目标、几何/实例缓冲、材质纹理和缓存。共享对象按物理分配计一次，诊断同时展示实例归属和共享量。申请在资源创建前预留，失败或释放时归还。

估算示例，480 × 600 DIP、200% DPI：

| 数据 | 估算 |
| --- | --- |
| 30,000 条、每条 64 字节实例属性 | 1.83 MiB |
| 960 × 1200 RGBA16F 场景目标 | 8.79 MiB |
| 960 × 1200 的 4 字节深度目标 | 4.39 MiB |
| 两张同尺寸 BGRA8 交换链缓冲 | 8.79 MiB |

还需加上输出图层、纹理、Bloom、缓存和驱动实际开销。上述数值不能当成总内存承诺。将 Bloom 降到半尺寸、复用中间目标后再测量是否满足预算。

`WidgetGpuResult.drawMs` 当前是 CPU 侧绘制提交时间。新增 GPU 时间戳及延迟读取的 disjoint 查询，分别报告 CPU 提交、GPU 执行、提交频率。后台或设备不支持的计数返回缺失，不能用估算代替。

进程报告同时记录 Shell 和脚本子进程的工作集、私有提交、实例数和冷/热启动阶段。查询到的系统显存占用与自身资源账本分别展示。

## 12. 文件级工作清单

下表“新增”文件名均为建议，不代表已存在。

| 位置 | 修改内容 |
| --- | --- |
| `kong-plugin-sdk/schema/contract.json` | 新能力、资源版本和公共限额 |
| 新增 `kong-plugin-sdk/schema/gpu-scene.schema.json` | 资源、材质 DAG、pass 和 uniform schema |
| 新增 `kong-plugin-sdk/src/gpu.mjs` | 资源收集、二进制布局校验和规范化 |
| `src/index.d.ts`、`src/bridge.js` | `gpuScene` 类型、属性、事件及小参数序列化 |
| `src/compile.mjs`、`src/integrity.mjs` | 打包 GPU 资源、推导能力、覆盖内容摘要 |
| `cli.mjs`、`src/dev.mjs` | 资源读写、精简启动、edit/remix、资源监听和验证 |
| `src/preview.mjs`、`src/matrix.mjs` | 透明截图与 GPU 场景测试选项 |
| 新增 `kong-render/src/gpu_scene.rs`、`gpu_graph.rs` | 资源和 DAG 类型、校验、复杂度和预算 |
| `kong-render/src/lib.rs`、`retained.rs` | 新节点、已注册资源、命令 8、参数合法性 |
| `kong-render/src/main.rs` | 精简 `gpuCatalog` 启动格式，保持脚本限制 |
| `kong-render/src/ffi.rs` | 资源元数据注册与有界数据加载接口 |
| `apps/shell/plugins/widget_scene.h` | 与 Rust 同步新增 C ABI 声明 |
| `widget_catalog.h/.cpp` | 新包限额、GPU 资源校验、共享 PackagePayload |
| `plugin_installer.cpp` | 读取上限、安装/恢复完整性、共享内容访问 |
| `widget_host.h/.cpp` | 资源目录、快照、输入状态、GPU 参数和渲染路径 |
| `desktop_widgets.cpp`、`embedded_widget_host.cpp` | Package 共享及能力/回退处理 |
| `widget_gpu_presenter.h/.cpp` | 连续调度泛化、资源账本、查询与恢复 |
| 新增 `widget_gpu_scene.*`、`widget_gpu_resources.*` | 通用绘制和资源生命周期 |
| 新增 `widget_gpu_material.*`、`widget_gpu_postprocess.*` | 管线与后处理 |
| `widget_canvas.h/.cpp` | 合成 GPU 场景图层 |
| `native_widget_window.*` | 稳定命中形状来源和输入状态接入 |
| `plugin_compositor.h` | 后续批次接入通用 GPU 图层；首版明确回退 |
| 新增 `apps/gpu-compiler/main.cpp` | 短生命周期材质编译工具 |
| `cmake/LayerPlatform.cmake`、`WidgetPlugins.cmake` | 新源文件、工具和编译依赖 |
| `tests/unit/CMakeLists.txt` | 新测试目标 |
| `apps/plugin-preview/main.cpp`、`benchmark.cpp` | 透明输出、固定时间输入和准确性能口径 |
| `kong-plugin-sdk/build-sdk-package.py` | 编译工具、资源 schema、样例和包校验 |
| `native-rebuild/tools/package-release.ps1` | 客户端随包工具和运行依赖检查 |
| `kong-skills/kong-widget/SKILL.md`、SDK 文档 | 插件作者使用新能力的规范与限制 |

更新 Rust 新模块后必须把它们加入 `WidgetPlugins.cmake` 的 Cargo 自定义命令依赖。否则编辑源文件可能不会触发外层构建。

`src/generate.mjs` 生成 `widget_contract.h`。通过生成命令更新产物，不手工维护两份能力表。

## 13. 分批实施与完成条件

| 批次 | 可独立演示的交付 | 完成条件 |
| --- | --- | --- |
| A，资源和三角形 | 静态 `gpuScene` 三角形包，加载两个不同资源版本 | pack/check/preview 同路校验，旧包测试通过，无大资源进入脚本 |
| B，通用实例与材质 | 30,000 实例、网格、透视、插件自定义颜色和顶点位移 | 材质图更换无需修改宿主，稳态无缓冲重复上传 |
| C，时间与交互 | 同一个通用场景的参数过渡和局部指针响应 | 反向连续点击不跳变，移动不产生脚本请求洪峰 |
| D，后处理 | 插件自行组合的 HDR/Bloom 与透明图层 | 白、黑和彩色底透明测试通过，预算包含中间目标 |
| E，业务验证 | 圣诞树和动态波浪网格两个普通 `.kong` | 宿主无场景名分支，两个包独立发布和更新 |
| F，发布验收 | SDK、宿主、编译工具、文档、诊断和回归报告 | 新旧能力协商、无 GPU 回退、多实例、设备恢复、内存检查完成 |

每批先提交测试和最小可运行包，再扩大能力。不在第一次交付中实现完整三维引擎、通用物理或运行期任意着色语言。

## 14. 圣诞树验收包

该包仅使用公开通用接口。

- `particles.bin` 中 30,000 条稳定实例记录，包含树形和星云锚点。
- 插件材质图根据时间、局部指针、相位及 `expansion` 计算运动和颜色。
- 两条光带、两组底环、雪和流星是不同 draw，使用不同表达式和实例数据。
- 四类挂饰和星体使用三角网格及统一的光照坐标。
- 点击只切换 `expansion` 的目标，星云停留到下一次点击。
- 场景中所有形态、配色和时间参数位于插件资源或脚本。

另一验收包使用波浪网格、表面光照和鼠标涟漪，不依赖粒子布局。它用来检查材质系统是否真正通用。

## 15. 测试与发布

### 自动化

- SDK 测试覆盖新增字段、超限、未知 ID、错误布局、edit/remix 完整性和旧包不变。
- Rust 测试覆盖图类型、环检测、索引越界、非有限数、复杂度、资源元数据及补丁大小。
- C++ 测试覆盖资源账本、缓存版本、生命周期、命令合成和设备失败路径。
- 扩展已有 `widget_gpu_test.cpp` 的多实例、跨进程输入和 GPU/软件切换测试。
- 材质编译失败、超时、工具缺失时显示回退图与明确诊断，当前有效场景不被破坏。

### 视觉与交互

新增 CLI 选项草案 `capture --transparent`，复用底层 GPU Capture，但去掉预览底色，并保留实际 Alpha。GPU 返回预乘像素时，在编码为 PNG 前转换为直通 Alpha，正确处理零 Alpha。

新增固定时间事件轨迹回放，至少包含 pointer move、enter、leave、press 和逆向切换。现有单次 `--press` 无法验证连续点击和中途反向。

测试 96/144/192 DPI、横竖比变化、显示器迁移、隐藏恢复、软件回退。对树形、星云和过渡中点分别输出透明图及黑白底合成图。

### 性能

预热与冷启动分开。对 1/4/8 个实例记录资源上传字节、脚本请求、IPC 字节、CPU/GPU 时间分位数、内存和提交频率。

60 FPS 是参考目标，不当成未经测试的保证。提出初始目标时需记录设备、物理像素、draw/pass 数量和质量档位。现有 benchmark 的 GPU visible 路径只跑单实例，应先扩展该路径，不能拿软件多实例模式代替。

### 构建入口

沿用仓库已有 Windows x64 MSVC 环境：

```powershell
npm ci --prefix kong-plugin-sdk
node kong-plugin-sdk/src/generate.mjs
node --test --test-concurrency=1 kong-plugin-sdk/cli.test.mjs kong-plugin-sdk/mcp.test.mjs kong-plugin-sdk/src/*.test.mjs
cargo test --manifest-path kong-render/Cargo.toml
```

在 `native-rebuild` 下继续使用：

```powershell
cmake --preset windows-release
cmake --build --preset windows-release
ctest --preset windows-release
cmake --build --preset windows-release --target kongdesktop-widget-sdk
```

增加编译工具后，SDK 打包目标及客户端发布打包必须依赖该工具。CLI、宿主和工具的版本/能力不一致时阻止发布。新组件先在独立预览与临时测试 profile 验收，再安装到真实实例。

## 16. 首版仍然存在的边界

- 沿用每实例 QuickJS 进程，原生方案仍有现存脚本宿主基础内存。
- 首版几何由开发工具生成并打包，动态大块资源上传后续实现。
- 简单透明材质和排序无法承诺任意复杂相交玻璃的物理精确效果。
- 软件回退只提供已声明静态图，不能复现所有 GPU 动效。
- 容器、逐像素动态命中和通用计算任务分批实现，明确通过能力表告知。
- 上述实现和性能都尚未完成。本次只产出基于当前源码的方案文档。

## 2026-12-21 首版实现进度

本节记录落地范围。前文保留目标设计和后续验收项。实际资源格式以 `kong-plugin-sdk/schema/gpu-scene.schema.json` 和 `kong-plugin-sdk/GUIDE.md` 为准。

- `gpuScene`、命令 8、短 `gpuCatalog`、4 KiB 参数上限、场景注册和回退图验证已接通。C++ 负责缓冲区校验、材质图类型推导和 HLSL 生成，Rust 在 retained 层核验引用、范围及更新。`gpu.json` 以紧凑 JSON 字符串存入包并参与摘要。原始包和解码后的缓冲区由同一包的实例共享。
- 编译器使用限时 Job 和匿名共享内存。每个已加载资源集编译一次。设备侧缓存按设备和共享场景对象复用，尚未做跨独立加载的内容寻址。通用图元包含实例点、非索引和索引三角形，顶点使用 float4 对齐，插件负责投影。后处理为固定 HDR mip 辉光及可配置色调映射。
- 实际模板为 `gpu-wave` 和 `gpu-noel`。`capture --transparent` 保留 Alpha，连续两个 `--press` 可采样回程。`KongPluginBenchmark.exe <file.kong> 4 120 gpuScene` 运行可见多实例测试。短测结果及限制见本次交付目录 `build-artifacts/gpu-scene-release/README.md`。
