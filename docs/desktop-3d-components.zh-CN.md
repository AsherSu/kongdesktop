# 桌面组件的 3D 模型能力

视觉组件和游戏组件共用一条模型资源与桌面 GPU 渲染链路。SDK 在开发和打包阶段转换模型，组件脚本在运行时控制场景，Windows 桌面宿主校验预转换资源并使用 D3D11 绘制。

## 能力分层

| 层 | 职责 | 主要入口 |
| --- | --- | --- |
| SDK 导入工具 | 读取源模型、生成 v2 GPU 场景资源和导入报告 | `kong-plugin-sdk/cli.mjs`、`tools/model-import.mjs` |
| 组件脚本 | 展示模型，控制相机、灯光、位置、旋转、颜色和动画；游戏组件还可响应游戏输入并推进物理世界 | `<gpuScene>`、`useScene()`、`useGameLoop()`、`createPhysics3D()` |
| 桌面宿主 | 校验包与能力声明、解析场景目录、编译受限材质图并调度原生绘制 | `widget_catalog.cpp`、`widget_gpu_resources.cpp`、`widget_gpu_compiler.cpp` |
| Windows GPU 渲染 | 绘制模型纹理和三角形、处理深度与透明混合，并合成到组件图层 | `widget_gpu_scene.cpp`、`widget_gpu_presenter.cpp` |

```mermaid
flowchart LR
    A[GLB / glTF / OBJ / FBX] --> B[SDK 离线转换]
    B --> C[gpu.json v2]
    C --> D[.kong 完整性与能力校验]
    D --> E[桌面宿主解析模型目录]
    E --> F[GPU 材质程序编译]
    G[视觉组件或游戏组件脚本] --> H[场景参数与游戏步进]
    H --> K[GPU 场景参数与快照]
    F --> I[D3D11 场景绘制]
    E --> I
    K --> I
    I --> J[桌面组件合成]
```

## 两种组件如何使用模型

视觉组件直接挂载一个 `<gpuScene>` 图层，指定 `source`、`fallbackImage` 和需要的动画帧率。`uniforms`、`transitions`、`onPress`、`onWheel` 等属性用于驱动场景和接收图层输入。软件绘制模式使用包内回退图。

游戏组件继续通过 `widget({ game: ... })` 和 `useGameLoop()` 运行脚本逻辑。`useScene()` 提供模型实体、动画、相机、灯光和部件包围盒拾取；`scene.props` 作为 `<gpuScene>` 的渲染输入。`createPhysics3D()` 提供基于 cannon-es 的脚本侧 3D 物理世界，组件脚本将物理结果同步到模型实体变换。

两种组件绘制模型时使用同一个桌面 GPU 路径。游戏步进与场景渲染的职责不同，脚本通过游戏循环更新场景参数，桌面 GPU 服务消费提交的参数和预制资源。

## 模型导入与资源格式

在 SDK 项目中执行以下命令可导入单个模型，或根据 `scene.json` 导入多个模型。配置文件中的模型路径相对 `scene.json` 解析，`sampleHz` 默认 15，允许 1–60 的整数，导入器会按资源预算降低实际采样率。

```powershell
node cli.mjs import-model my-scene my-scene/ship.glb
node cli.mjs import-model my-scene my-scene/scene.json
```

转换产物为项目根目录的 `gpu.json` 与 `model-report.json`，然后照常执行 `check`、`preview` 和 `pack`。

导入器通过 Three.js 加载 GLB/glTF、OBJ 和 FBX。外部缓冲区及贴图须为模型目录内的本地资源。OBJ 使用基础 MTL 信息，FBX 是尽力转换路径，复杂材质、约束或贴图需复核。模型以初始包围盒中心为原点，并将最长边归一到 2 个场景单位后再应用配置缩放。

动画在导入阶段采样为顶点姿态帧，GPU 在相邻姿态间插值。运行时控制接口支持播放、暂停、跳转、调速和淡入切换。拾取根据各部件包围盒测试，因此透明区域和动画造成的空隙可能出现误命中。

v2 `gpu.json` 包含场景绘制描述、顶点/姿态缓冲区、纹理和模型实体目录。打包时资源与脚本一同写入 `.kong`，纳入包完整性校验，并声明 `gpu.modelScene` 等 GPU 能力。宿主启动脚本时从大资源段提取场景参数目录，GPU 几何和纹理保留在原生资源侧。

## 运行时渲染

桌面组件宿主先验证资源版本、Base64 数据、尺寸、缓冲区、绘制数量、索引及场景参数范围。模型的着色逻辑以受限材质图随包传入，由桌面端的 `KongGpuCompiler.exe` 编译为 D3D 字节码。编译器以短生命周期受限子进程运行。

`WidgetSceneRenderer` 为静态模型与纹理建立 GPU 资源，接收每次场景快照中的参数，并执行三角形绘制、深度测试、透明混合及后处理。`WidgetGpuPresenter` 管理提交、尺寸变化和内存预算。GPU 场景绘制结果接入桌面组件合成流程。宿主未启用 GPU 渲染时，模型图层回退到组件声明的 PNG。

## 当前支持范围与配额

- 导入格式为 `.glb`、`.gltf`、`.obj` 和 `.fbx`。glTF 扩展范围由导入器中的允许列表决定。
- 基础材质能力包括基色贴图、顶点颜色、UV 变换、环境光、方向光和无光照材质。材质实现覆盖基础 PBR 输入子集，透明物体按导入批次顺序绘制，镜头变化时批次顺序固定。
- 导入器会把纹理最长边缩放到至多 1024 像素，桌面资源校验器允许的单边上限为 2048 像素。
- 目前的 SDK 指南规定每场景至多 12 个模型实体、32 个绘制批次、16 张纹理；单模型至多 24 个动画片段、4096 帧。v2 解码资源上限为 16 MiB，`.kong` 包体上限为 24 MiB，组件脚本启动包仍受 1 MiB 限制。
- 桌面资源校验器还限制每场景三角形数、纹理尺寸、参数数量和 GPU 预算。最终是否可运行由 SDK 校验、桌面端资源解析及 GPU 编译共同决定。

## 已知实现差异

当前 v2 资源解析器允许最多 32 个不同材质程序，但桌面独立编译协议 `core/gpu/compiler_protocol.h` 中只分配 8 个程序槽，`GpuResources::Compile()` 也会在程序数超过 8 时失败。因此，含超过 8 个不同 GPU 程序的包可能通过资源解析，却在首帧检查或运行时编译阶段失败。多模型或多材质组件应使用桌面预览验证实际编译结果。这是当前实现限制，和 SDK 导入器所允许的 12 个模型实体不是同一项配额。

## 代码入口

- [模型导入 CLI](../kong-plugin-sdk/cli.mjs) 与 [导入器](../kong-plugin-sdk/tools/model-import.mjs)
- [场景控制 API](../kong-plugin-sdk/src/scene.js)、[3D 物理 API](../kong-plugin-sdk/src/physics3d.js) 与 [SDK 指南](../kong-plugin-sdk/GUIDE.md)
- [包资源解析](../native-rebuild/apps/shell/plugins/widget_catalog.cpp) 与 [GPU 资源校验](../native-rebuild/platform/windows/widget_ui/widget_gpu_resources.cpp)
- [GPU 材质编译](../native-rebuild/platform/windows/widget_ui/widget_gpu_compiler.cpp)、[编译协议](../native-rebuild/core/gpu/compiler_protocol.h) 与 [场景绘制](../native-rebuild/platform/windows/widget_ui/widget_gpu_scene.cpp)
- [GPU 提交服务](../native-rebuild/platform/windows/widget_ui/widget_gpu_presenter.cpp)
