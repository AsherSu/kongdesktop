# Dock 与灵动岛皮肤系统（Container Skin v2）方案设计

> 状态：**方案提案，未实现**  
> 快照：2026-12-23 18:10（Asia/Shanghai），基线 `cce9042`。  
> 范围：`dock.theme@1` / `island.theme@1` 容器主题的下一版。组件自身的 `theme.variables` 不在本文范围。

## 0. 摘要

- 现有的 `dock.theme@1` / `island.theme@1` 是 **v1 主题包**：`theme.json` 只有 `background / accent / opacity` 加一个 `radius` 或 `speed`，绘制代码直接写在 `dock_window.cpp` 与 `island_window.cpp` 里。
- 建议做一个 **声明式、能力协商、无脚本的 v2 皮肤**：同一个 `kind: "theme"` 包、同一个 slot，`theme.json` 升到 `version: 2`，manifest 增加 `requires: ["theme.container.v2"]`。
- 皮肤只控制**容器外观**：底材覆盖、填充、描边、圆角、九宫格 PNG、状态变体、点缀色。**不改**布局、命中、窗口尺寸、图标/文字/组件内容、数据与权限。
- C++ 把皮肤解析成共享的 `SkinSpec`，用新的 `SkinPainter` 直接画到现有 `WidgetCanvas` 上；不新增线程、进程或渲染表面。v1 路径原样保留。
- 首版不做脚本、任意位置自由绘制、动画曲线、插件内容卡片、Launchpad、控制中心；这些放进后续阶段。

## 1. 目标与非目标

**目标**

1. 作者只写 `theme.json` + 可选 PNG，就能做出与 v1 明显不同的 Dock / 灵动岛外观，不需要改 C++。
2. 空值 / 缺省时保留用户现有设置；应用皮肤时可预览；移除皮肤即可恢复。
3. 复用现有 `WidgetCanvas`、PNG 资产校验/解码、插件安装与实例机制、Plugin Center。
4. 有明确的安全与资源预算，不让皮肤成为任意代码或 GPU 滥用入口；字体暂不支持。
5. 旧 v1 主题包与旧客户端行为不变。

**非目标（v2.0）**

- 不支持脚本、网络、文件路径、DOM/HTML、任意 HLSL 或新的 GPU 进程。
- 不改变 Dock 的图标尺寸、间距、位置、屏幕、边缘、动画开关；不改变灵动向的窗口位置、尺寸、展开/收起状态机、命中区域。
- 不接管 Dock 图标、文字、扩展组件、系统托盘、通知内容、卡片内部样式。
- 不改 Launchpad、控制中心、菜单、右键菜单、通知详情中的系统控件样式。
- 不在 v2.0 引入动画时长/曲线；动画速度仍由用户设置控制（v1 的 `speed` 保留旧行为）。

## 2. 现状核查（为什么需要 v2）

| 现状 | 代码证据 | 影响 |
| --- | --- | --- |
| 只有两个主题 slot，容量各为 1 | `contract.json` 的 `dock.theme` / `island.theme`；`PluginInstanceRegistry::Capacity` | 模型合适，继续沿用 |
| v1 `theme.json` 恰好 4 个字段：Dock 为 `background/accent/opacity/radius`，灵动岛为 `background/accent/opacity/speed` | `widget_catalog.cpp` 的 `isTheme` 分支；`cli.mjs` 的 `validate` 主题分支 | 只能换色、透明度和圆角，不能换底材、渐变、图片或状态 |
| 主题包 `entry == "theme.json"`、无权限、无脚本，文档大小上限 64 KiB；解析要求 `doc.size()==4` 且不含 `requires` | `widget_catalog.cpp` | 不能装资产；也没有能力协商的位置，需要为 v2 扩分支 |
| 包在 `EmbeddedWidgets::Reconcile` 中变成 `ContainerTheme {background, accent, opacity, radius, speed}` | `embedded_widget_host.cpp`；`platform/windows/widget_ui/plugin_view.h` | 结构体是 v1 数据形状，不能承载状态、资产、分区 |
| Dock 用 `look.theme` 覆盖圆角，在底材上叠一层 `background`，并用 `accent` 画运行小点 | `dock_session.cpp` 的 `SetPlugins`；`dock_window.cpp` 约 704、728、923 行 | 绘制逻辑硬编码在窗口类里；只能叠色 |
| 灵动岛在 `Draw()` 里叠 `background`，展开时画 `accent` 小横条；`speed` 直接覆盖 `display.animationSpeed`，移除时恢复 `baseSpeed` | `island_window.cpp` 约 2739、2872、3910 行 | 同样是硬编码；`speed` 覆盖用户偏好，优先级没有统一规则 |
| 主题包走普通插件实例/注册表/启用流程；经历 `Editor / plugin-settings` 的 slot 标签 | `plugin-settings.js`、`plugin_instance_registry.cpp` | 安装链路可复用，但 UI 没有“皮肤预览/应用/撤销”概念 |
| `examples/` 无主题示例；GUIDE 没有主题章节；CLI `preflight` 对主题直接 return | `kong-plugin-sdk/cli.mjs`；`kong-plugin-sdk/GUIDE.md` | 没有可验证的样例与预览，作者只能猜颜色效果 |
| 主题校验在 SDK `cli.mjs` 与 C++ `widget_catalog.cpp` 各写一次 | 两处 | v2 字段变多后容易漂移；需要共享规格 / 生成限制表 |

**结论**：v1 的 slot 与安装模型值得保留；问题主要在 **包格式太窄、类型断层（`ContainerTheme`）、绘制逻辑分散、无预览/回退语义**。v2 应在这四点上升级，而不是另起一套插件系统。

## 3. 设计原则

1. **皮肤画壳，内容归宿主**。皮肤只在宿主给定的命名区域上画背景、边框、装饰；图标、文字、扩展组件、命中逻辑由宿主拥有。
2. **声明式、无脚本**。只接受 JSON + PNG；不执行作者代码。
3. **不破坏性应用**。皮肤是绘制时覆盖层，不改用户的 Dock/灵动岛偏好文件；禁用皮肤立刻回到原样。
4. **状态由宿主决定**。皮肤只能声明它在宿主提供的状态名下的样式，不参与状态机。
5. **一份规格、三端校验**。SDK、C++ 目录、预览共用同一份 schema / 生成表；C++ 仍独立做最终校验，不信任包。
6. **默认回落**。皮肤无效或绘制失败时回落到用户当前外观，不能把窗口/任务栏卡住。

## 4. 总体结构

```text
theme.json v2 + PNG
        │  node cli.mjs check / preview / pack
        ▼
     .kong (manifest + theme + assets + license + integrity)
        │  WidgetCatalog::Parse：schema 校验 → 资产校验 → SkinSpec（一次）
        ▼
  Package.skin (shared_ptr<const SkinSpec>)
        │  EmbeddedWidgets::Reconcile：不复制、不解析
        ▼
  PluginView.skin
   ├── DockSession::SetPlugins → DockAppearance.skin → DockWindow
   └── IslandWindow::SetPlugins → pluginSkin → Draw()
        │
        ▼
  SkinPainter::Paint(WidgetCanvas&, part, state, rect, dpi, tokens)
        │  fill / border / radius / nine-slice image
        ▼
  现成的 WidgetCanvas → 分层窗口 / GPU 合成链（不变）

v1 路径：Package.theme(JSON) → ContainerTheme → 原绘制代码（不变）
```

**包与能力协商**

- 保持 `kind: "theme"`、`entry: "theme.json"`、`slot: "dock.theme@1" | "island.theme@1"`、`permissions: []`。
- 新能力名建议：`theme.container.v2`（加入 `contract.json.features`，并由 `generate.mjs` 同步到 C++ 的 `widget_contract.h`）。
- v2 的 manifest 必须 `requires: ["theme.container.v2"]`。旧客户端读到未知 capability 时会按现有逻辑报 `unsupported capability: theme.container.v2`，而不是导入成一个半残皮肤。
- v1 包不要求该能力；新客户端同时接受 v1 与 v2。同一 slot 容量仍为 1，应用新皮肤会像现在一样禁用同 slot 的上一个主题。

**manifest 示例**

```json
{
  "id": "dev.studio.aurora",
  "name": "极光玻璃",
  "version": "1.0.0",
  "apiVersion": 2,
  "kind": "theme",
  "entry": "theme.json",
  "slot": "dock.theme@1",
  "permissions": [],
  "requires": ["theme.container.v2"]
}
```

> 注意：当前 `widget_catalog.cpp` 的主题分支要求 `doc.size()==4` 且 `!requiresFeatures`，且 manifest 的键数固定为 8/9；v2 需要单独分支，不要修改 v1 的严格检查。

## 5. v2 皮肤格式（草案）

`.kong` 顶层仍是一个 JSON：`manifest`、`theme`、可选 `assets`、`license`、`integrity`。`theme` 对应作者源码里的 `theme.json`。

```json
{
  "version": 2,
  "tokens": {
    "accent": "#74d7ff",
    "hairline": "#ffffff40",
    "radius": 30
  },
  "parts": {
    "dock.surface": {
      "backdrop": "inherit",
      "radius": "@radius",
      "fill": {
        "type": "linearGradient",
        "from": [0.5, 0],
        "to": [0.5, 1],
        "stops": [[0, "#ffffff1c"], [1, "#00000000"]]
      },
      "border": { "color": "@hairline", "width": 1 },
      "image": {
        "asset": "assets/frame.png",
        "mode": "nineSlice",
        "insets": [28, 18, 28, 18],
        "opacity": 0.9
      },
      "states": {
        "dragging": { "border": { "color": "@accent", "width": 1.5 } }
      }
    },
    "dock.itemHover": { "radius": 16, "fill": { "color": "#ffffff18" } },
    "dock.runningIndicator": { "color": "@accent", "width": 16, "height": 4 },
    "dock.separator": { "color": "#ffffff30" }
  }
}
```

- `tokens`：颜色/尺寸命名常量，字段里用 `@name` 引用；加载时一次性解析，不在绘制热路径查字符串。
- `assets` 在 `.kong` 顶层（与 widget 包一致），`theme.json` 只写 `assets/xxx.png` 路径。PNG 校验与解码复用现有 widget 资产链路（`assets.mjs` / `assets.rs` 的限额）。
- `parts` 的键是**宿主定义的命名部件**，不接受任意坐标、任意图层或自定 z-order。
- `states` 只允许宿主为该 part 提供的状态；未声明时使用该 part 的默认样式。状态只做字段覆盖。

### 5.1 首版部件清单

| 容器 | Part ID | 宿主区域 / 绘制时机 | 允许状态 |
| --- | --- | --- | --- |
| Dock | `dock.surface` | 整条 Dock 玻璃/底材上的表面，图标之前；可使用 `backdrop: inherit\|none` | `default`、`dragging` |
| Dock | `dock.itemHover` | 悬停图标的圆角底片；图标前后顺序由宿主决定 | `default` |
| Dock | `dock.runningIndicator` | 图标下方“正在运行”指示 | `default` |
| Dock | `dock.separator` | 分区/系统托盘分隔线 | `default` |
| 灵动岛 | `island.shell` | 胶囊/展开面板/通知外轮廓；在内容之前 | `compact`、`expanded`、`notice` |
| 灵动岛 | `island.accent` | 展开时底部的小横条（对应现在 `pluginTheme->accent`） | `expanded` |

首版的 `dock.surface` 与 `island.shell` 才能声明 `backdrop`。`inherit` 表示保留用户选择的玻璃/毛玻璃/亚克力底材，皮肤在其上叠加；`none` 表示不画底材，由皮肤自己铺满。默认值为 `inherit`。

> 不在首版的候选部件：`dock.itemTile`（全局图标底板）、Dock 反射、`dock.controlCenter`、`island.card`（展开卡片外壳）、导航点、Launchpad、控制中心。等首版被验证后再按同样方式加入，避免一次把 4k 行的 `island_window.cpp` 全部打开。

### 5.2 样式原语（首版）

| 字段 | 说明 | 约束（建议） |
| --- | --- | --- |
| `radius` | DIP 圆角 | 0–96；`dock.runningIndicator` 等用特化字段 |
| `fill` | `{color}` 或 `{type:"linearGradient", from:[x,y], to:[x,y], stops:[[pos,color],…]}` | 颜色 `#RRGGBB` / `#RRGGBBAA`；坐标 0–1；stop 2–6 个；不支持位图滤镜 |
| `border` | `{color,width}` | 0–8 DIP；只画内描边，避免改变外部命中范围 |
| `image` | `{asset, mode:"stretch"\|"tile"\|"nineSlice", insets?:[l,t,r,b], opacity}` | 每 part 1 张；九宫格 insets 0–512；仅在宿主给出的 part 矩形内绘制 |
| `shadow` | `{color, x, y, blur, spread}` | **只在宿主 reserved bleed 内**画，不扩大窗口；首版可只允许 `island.shell` / `dock.surface` 使用，blur ≤ 32 |
| `states` | 各状态下的字段覆盖 | 只允许该 part 白名单内的状态与字段 |
| `dock.runningIndicator` | `{color,width,height}` | width/height 4–48 DIP；不再改变颜色以外的东西 |
| `dock.separator` | `{color}` | — |
| `island.accent` | `{color,height,maxWidth}` | height 2–8 DIP，maxWidth 12–96 DIP |

- 所有颜色必须在 sRGB 范围内；alpha 用 RGBA 十六进制表示，不再用 `opacity` 百分比单独做第二套透明度（v1 的 `opacity` 只保留给 v1）。
- 所有长度是 DIP，宿主按 DPI 折算物理像素。
- `shadow` / 装饰的绘制被裁到窗口已有的 bleed margin 内（Dock 现有 Headroom/ExtraWidth，灵动岛 canvas 大于 shell）；不能要求扩大窗口或命中范围，所以不会卡到桌面点击。**首版也可以把 `shadow` 留到 Phase 2**，视真实样例是否必需。

### 5.3 明确不提供的字段

`width/height/position` 布局、`pointerEvents`、`hitRegions`、`zIndex`、`script`、`font`、`text`、`onClick`、网络/URL、文件路径、HLSL/GLSL、自定义事件。皮肤不能决定任何几何位置或交互，进而不会破坏双击、拖放、右键、边缘唤出、悬停放大等现有逻辑。

## 6. 运行时设计

### 6.1 解析与类型

- 新模型放 **`core/skin/`**（纯 C++，不依赖 Win32）：`SkinSpec`、`SkinPart`、`SkinPaint`、`SkinBorder`、`SkinImage`、`SkinState` 等；字符串 token 在 parse 时解析为颜色/浮点，热路径不保留 JSON。
- `widget_catalog.cpp`：
  - `theme.version == 2` 走新分支；要求 slot 为 `dock.theme@1` / `island.theme@1`、`kind=="theme"`、`requires` 含 `theme.container.v2`、`permissions` 为空、`entry=="theme.json"`。
  - 校验顶层键集合、schema、所有 part/state 白名单、字段范围、token 引用、资产（现有 PNG 校验），计算/核对 integrity（包含 manifest、theme、每个 asset、license）。
  - 成功后 `Package` 持有 `std::shared_ptr<const SkinSpec>` 与（已解码/可解码的）资产；`Package` 仍是所有实例共享的单一对象。
  - 保留 `Package.theme` 给 v1；v2 不走 `ContainerTheme`。
- `generate.mjs` 从新的 `schema/skin-v2.schema.json`（或 `theme-v2`）生成 C++ 可编译的 part / state / 限额常量，以及 TS 类型；SDK、C++ 的允许字段名单同源。C++ 仍做数值边界复核。

### 6.2 实例与传递

- `EmbeddedWidgets::Reconcile` 已经把 `Package` 按实例复制成一个 `Instance`；新增 `Instance::skin` 仅复制 `shared_ptr`，不复制已解析结构或资产。
- `PluginView`（`platform/windows/widget_ui/plugin_view.h`）增加 `std::shared_ptr<const SkinSpec> skin`，与现有 `ContainerTheme theme` 并存：
  - v1 → `theme` 有值，`skin` 为空；
  - v2 → `skin` 有值，`theme` 保持默认。
- `DockSession::SetPlugins` 与今天一样取走 `dock.theme@1` 视图，但比较的是 `skin` 指针 / 内容版本，而不是 4 个旧字段；`DockAppearance` 持有同一个 `shared_ptr`。
- `IslandWindow::SetPlugins` 同理，替换 `pluginTheme` 分支；**不再修改 `display.animationSpeed`**（v2 不接管动画；v1 仍走旧分支，不改 v1 行为）。
- `PluginInstanceRegistry::Capacity` 维持主题 slot 各 1；应用新皮肤时 `Configure` 的 `single` 逻辑自动禁用旧主题。

### 6.3 绘制

新模块建议：`platform/windows/widget_ui/skin_painter.{h,cpp}`

```cpp
// 草案
void PaintSkinPart(WidgetCanvas& canvas,
                   const SkinSpec& skin,
                   SkinPartId part,
                   SkinStateId state,
                   WidgetRect rect,
                   float dpi,
                   float bleed);
```

- 输入只有：已解析的 `SkinSpec`、命名 part、宿主状态、part 矩形（DIP）、DPI、可用 bleed。`SkinPainter` 不知道窗口、指针、文件名、脚本。
- 用 `WidgetCanvas` 现有 `Rounded` / `LinearGradient` / `PushClip` / `ImageBitmap` 等原语；九宫格在 helper 里分 9 块画（或 8 边 + 中心），不改 `WidgetCanvas` 公共接口。
- 绘制顺序固定在宿主：
  1. 若 `backdrop=="inherit"`，走用户选择的现有底材；若 `none` 则跳过。
  2. `dock.surface` / `island.shell` 的 fill、border、image、shadow。
  3. 内容：Dock 图标、倒影、插件、运行点；灵动岛文字、卡片、插件、通知内容。
  4. `dock.runningIndicator` / `dock.separator` / `island.accent` 等 overlay part。
- 所有绘制裁到 part 矩形 + 允许的 bleed；皮肤不能遮住内容安全区外的可点击文字（overlay 只有宿主专门留出的小区域）。
- **缓存**：`SkinSpec` 在加载时编译一次；每个 part/state 的解析结果可预展开；图片按 asset + 目标物理尺寸/DPI 缓存，按包共享；窗口重绘时只发少量 draw，不做 JSON 解析、token 解析或 PNG 解码。
- **无新调度**：不在皮肤里注册计时器/动画/线程；不改变当前 Dock repaint 或灵动岛动画的触发条件。v2.0 无 `motion` 字段。

### 6.4 失败与降级

- `WidgetCatalog::Parse` 失败 → 包不导入，Plugin Center 显示不支持/无效原因；已有皮肤不受影响。
- 加载成功但绘制时图片/参数异常 → 该 part 回落到无皮肤样式；记录一次运行日志；下一帧仍尝试正常但不会崩溃/阻塞。
- 升级：复用 `DesktopWidgets` / `EmbeddedWidgets` 的 `Trial`/`previous` 机制；新包验证失败不会卸载旧版。
- 卸载/禁用皮肤 → 不触碰用户的 Dock / 灵动岛偏好，底材、圆角、颜色等立刻回到用户设置；行为与今天移除 v1 主题相同。

## 7. 用户与插件中心体验

1. **安装**：仍走插件中心「安装本地插件」；识别 `kind:"theme"`。列表显示类型「皮肤」、覆盖范围「Dock / 灵动岛」、是否需要新版本（缺少 `theme.container.v2` 的客户端显示「需要更新客户端」）。
2. **预览**：安装后先进入静态预览（不启用）。预览使用实际 `SkinPainter` 渲染一组固定状态：
   - Dock：`default`、`dragging`、四边方位、96/144/192 DPI、reflection on/off 的缩略图；
   - 灵动岛：`compact`、`expanded`、`notice`、tuck 前状态，有内容/空内容两种；
   - 预览图作为同源的 golden 图，不在运行时渲染临时窗口即可看到。
3. **应用**：点击「应用」才把该主题实例置为启用，并自动禁用同 slot 的旧主题。**不弹权限申请**（`permissions: []`）。
4. **撤销 / 回滚**：界面保留「上一套皮肤」ID（非必需可先只提供「恢复默认」= 禁用主题）。应用前记录当前活动皮肤 ID；因为皮肤不修改用户偏好，禁用/切换即恢复底材和所有被皮肤覆盖的视觉设置。
5. **冲突说明**：被皮肤接管的控件（Dock 材质/圆角、灵动岛的颜色等）显示「由皮肤控制」并置灰；值仍然保存在用户设置里，皮肤移除后恢复。位置、图标尺寸/间距、监视器、边缘、自动隐藏等几何/行为控件始终可用。
6. **v1 主题**：继续是「Dock 主题 / 灵动岛主题」旧标签，可正常安装使用；新内容只用「皮肤」。

**用户故事对应**（见 `docs/kongdesktop-client/user-stories.md` 的 US-R06）：先预览再应用、应用前保存活动皮肤 ID、冲突显示、卸载后恢复外观；其中「预览」与「冲突提示」是新增 UI，本方案把它们算进 Phase C，不是后端解析的副产品。

## 8. 安全、权限与预算

| 项目 | 首版建议 |
| --- | --- |
| 包大小 | v1 仍 64 KiB；v2 ≤ 1 MiB（与普通 widget 相同级别）；含 base64 资产 |
| 资产 | 复用现有 PNG 校验：≤ 8 张 PNG，每张 ≤ 256 KiB，≤ 1024×1024，总 PNG ≤ 512 KiB，总像素 ≤ 4 MP，禁止 APNG；只读包内 `assets/` |
| JSON | 严格键集合、深度/大小上限、枚举/数值范围校验；不接受未知字段、未知 part/state/token；无符号链接/外部路径 |
| 权限 | `permissions: []`；不新增任何数据字段/动作；包不联网 |
| 能力 | `theme.container.v2`；旧客户端因为不识别该能力会明确拒绝 v2 |
| 运行时 | 无脚本、无新进程/线程/定时器；一次解析，共享只读；不读取插件其他权限数据 |
| 内存 | 资产解码一次并跨窗口共享；放在 `Package` 的共享资源中，不按实例复制；纳入诊断/资源快照 |
| 绘制预算 | 每 part 只允许一条 fill + 一条 border + 一张 image（九宫格最多 9 个 draw segment）；总 part 数量固定且少；图片缓存按 asset+DPI 计；不做逐帧解码/重新校验 |

> 和现有 widget 包一样，`integrity` 是内容摘要，不是发布者签名；商店上架信任/签名仍由现有商店体系承担。

## 9. 兼容与迁移

- **v1 不变**：继续使用 `Package.theme` → `ContainerTheme` → 现有绘制路径。新代码不改变 v1 的 4 个字段与 `speed` 行为。
- **v2 新分支**：不修改 `ContainerTheme` 承载 v2；新增 `SkinSpec` 指针。旧客户端通过 `requires` 未知能力拒绝 v2。
- **自动回退**：如果某个已启用 v2 皮肤在降级后的客户端中不被识别，主题实例应像今天缺失插件一样不可用；不影响用户原偏好和桌面其他功能（现有 catalog 的未支持/失败处理）。
- **数据不迁移**：Dock / Island 的现有 `*.json` 偏好字段不改，皮肤不写入这些文件。`PluginInstanceRegistry` 继续记录启用状态，无需新表。
- **后续能力**：装饰层、motion、`theme.bundle`（一个包同时覆盖 Dock + 灵动岛）、Launchpad 等以新能力名/capability 递增，不破坏 v2.0 包。

## 10. 实施拆解

| 阶段 | 内容 | 主要落点 | 退出条件 |
| --- | --- | --- | --- |
| A. 规格与校验 | `theme-v2.schema.json`、part/state 白名单、token/资产规则；SDK validator + fixture；生成 C++ 常量 | `kong-plugin-sdk/schema/`、`src/skin.mjs`（新）、`cli.mjs`、`generate.mjs`、`core/skin/`、`apps/shell/plugins/widget_catalog.cpp` | 合法/非法 fixture 全过；v1 的现有测试不变；`generate --check` 通过 |
| B. 运行时接入 | `SkinSpec` 共享、`PluginView.skin`、Dock / Island 传值与绘制；PNG 解码共用；v1 共存 | `platform/windows/widget_ui/plugin_view.h`、`skin_painter.*`、`embedded_widget_host.cpp`、`dock_session.cpp`、`dock_window.cpp`、`dynamic_island_session.cpp`、`island_window.cpp` | 两个参考皮肤可实际显示；禁用即恢复；v1 外观不变 |
| C. 作者工具与预览 | `cli.mjs` 的 theme `preview/capture`、`KongPluginPreview --theme`、示例包（如 `examples/skin-aurora`、`examples/skin-arcade`）、GUIDE 章节 | `kong-plugin-sdk/cli.mjs`、`src/preview.mjs`、`apps/plugin-preview/`、`GUIDE.md`、`examples/` | 无 Shell 也能生成 Dock/Island 状态预览图；CI 可校验 |
| D. 产品体验 | Plugin Center「皮肤」卡片、应用/撤销、预览态、冲突置灰、上一套皮肤 ID；诊断信息 | `ui/plugin-settings.js`、`ui/bridge.js`、`ui/template-details.js`、相关 session/协议、`plugin-settings` | 预览不要改实际配置；应用可撤销；旧主题仍可启停 |
| E. 以后 | 装饰层（归一化矩形 layer）、motion（系数/时长，受用户开关与 reduced-motion 约束）、Dock/Island 配套 bundle、Launchpad/control center、卡片壳 | 同构扩展，另开 schema 版本/能力 | 由用户需求与首版数据决定 |

Phase A/B 可以独立完成验收，C 不应被拖到最后才做：**没有预览的皮肤系统无法评估质量**，参考皮肤和 golden 图在 A 阶段就要作为 fixture 存在。

## 11. 测试与验收

**解析 / 兼容**

- v1 主题（四种合法值、超限、缺字段、未知名）与既有行为完全一致。
- v2：合法最简 / 带 assets / 带 states；未知 key/part/state、非法颜色/token、超 range、损坏/超大 PNG、APNG、重复 id、slot 与 kind 不匹配均拒绝。
- 旧客户端拒绝 v2：`requires` 缺 `theme.container.v2` 时 package 不导入；新客户端同时接受 v1/v2。
- 完整性：manifest/theme/assets/license 任一被改动则校验失败。

**绘制 / 视觉**

- golden 截图：Dock 四边、idle/dragging、running dot、reflection 开/关、带/不带悬浮图标；灵动岛 compact/expanded/notice、胶囊与圆形卫星、tuck、多种 widget 内容。
- 96 / 144 / 192 DPI；多显示器不同 DPI 迁移；深浅壁纸背景/不同材质下 `backdrop:inherit` 与 `none`。
- 对齐 0/1/2 个插件的空态与满态。
- **命中不变**：同一布局下 `WM_NCHITTEST` / 点击 / 拖放 / 右键 / 边缘唤出 / 展开收起全部不因皮肤改变；像素级命中测试与不启用皮肤时一致。
- 无效皮肤 → 回退为用户设置；切换/卸载无残留。

**性能 / 稳定**

- Dock 空闲时 CPU/定时器数量不因皮肤增加；repaint 频率不变。
- 同配置下每帧绘制时间与 base 的差、内存增量和 PNG 解码次数有可重复基准；图片热路径不重复解码。
- 多窗口共享资产（同一包只一份）与多实例内存统计。
- 保存/恢复、设备/DPI 变化、升级/回滚、插件异常。

**产品**

- 预览不写入 profile；应用后禁用同 slot 旧皮肤；移除恢复用户偏好；冲突控件显示且可恢复；v1 与 v2 共存。

## 12. 备选方案与取舍

| 方案 | 结论 |
| --- | --- |
| 只往 `ContainerTheme` 里继续加硬编码字段 | 不取。每加一项要改解析、结构体、两处窗口绘制；不能表达图片、渐变、状态，且易让 4k 行窗口类继续膨胀 |
| 允许皮肤用 TSX / 插件式渲染 | 首版不取。会给 Dock/灵动岛引入脚本进程、布局或命中变更、启动/性能成本；现有 `theme` slot 约定无脚本、无权限。若未来要动画装饰，优先考虑受限的 GPU 图层而不是完整组件 |
| 新建 `kind:"skin"` 与独立 slot | 不取。重复实例/启用/卸载/能力协商；现有 `theme` 名称与语义足够，v2 通过能力名和 `theme.json` 版本升级 |
| 直接给 v2 引入自由 layer 坐标 | 不取（首版）。先固定 part 几何、验证效果与性能；后续再加归一化装饰层 |

## 13. 需要拍板的点

1. 首版的部件范围是否就是第 5.1 节的 6 个？尤其 Launchpad / 展开卡片中央的 widget 卡片外壳是否必须首批覆盖？
2. 是否要一期就支持**一套包同时覆盖 Dock + 灵动岛**（目前一个 package 只能选一个 slot）？建议先两个独立包，v2.1 再做可选 `bundle`；要一起上线的话需额外定义冲突优先级。
3. 是否接受 v2.0 **不包含动画曲线/速度**、仍由用户动画开关控制？v1 的 `island.speed` 保留为 legacy。
4. `backdrop: "none"` 时是否允许皮肤覆盖用户材质设置（UI 标明「由皮肤控制」）？建议允许，且不回写用户偏好。
5. 首版是否开放 `shadow`（受 bleed 限制）？它很有用，但会扩大 Phase B 的边界；建议先在参考皮肤上验证。

## 14. 关键代码位置

- 契约与槽位：`kong-plugin-sdk/schema/contract.json`（`dock.theme` / `island.theme`）；`kong-plugin-sdk/src/generate.mjs`。
- 主题解析：`native-rebuild/apps/shell/plugins/widget_catalog.cpp`（`isTheme` 分支、`Integrity`）。
- 实例与传递：`native-rebuild/apps/shell/plugins/embedded_widget_host.cpp`；`platform/windows/widget_ui/plugin_view.h`；`apps/shell/dock_session.cpp`；`platform/windows/dynamic_island/island_window.cpp`。
- Dock / 灵动岛绘制：`platform/windows/dock/dock_window.cpp`、`platform/windows/dynamic_island/island_window.cpp`；`platform/windows/widget_ui/widget_canvas.*`。
- SDK 主题校验/打包：`kong-plugin-sdk/cli.mjs` 的 `validate` / `bundle`；`kong-plugin-sdk/GUIDE.md`（目前无主题章节）。
- 产品故事：`docs/kongdesktop-client/user-stories.md` 的 US-R06（安装美化插件并回滚）。

---

*本方案只写设计与边界，不包含实现改动。建议先评审第 13 节的拍板点，再以 Phase A 的 schema + fixtures 开工。*
