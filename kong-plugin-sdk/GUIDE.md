# 用 TSX 写第一个 Kongdesktop 独立组件

[独立 SDK 快速开始](README-SDK.md) · [组件示例](examples/)

带 `--json` 的命令读取 `result` 或 `error`。支持 `usePersistentState`、直接绑定、关键帧、指针回调、独立播放控制权限、主题和性能扩展。

适用于 Windows x64。`init` 默认生成无数据权限的空白组件。本文使用 [脉冲模板](examples/pulse/widget.tsx)。

## 查看插件内部日志

在「插件中心 → 运行诊断」点击实例旁的「内部日志」。也可以展开默认折叠的「实时日志」，在来源菜单中选择插件。宿主事件和插件输出分别显示，同一插件的多份实例按编号区分。

插件可调用 `console.log`、`console.info`、`console.debug`、`console.warn` 和 `console.error`。例如在按钮回调中写入 `console.debug("切换布局", { page: 2 })`。不要输出令牌、用户设置值或其他私密信息。旧项目运行 `node kong-plugin-sdk/cli.mjs types <插件目录>` 可更新编辑器类型。

日志只保存在当前进程的内存中，每个插件最多保留 300 条。每个实例每次渲染最多输出 8 条，每秒最多 24 条，每条截取前 256 个 UTF-16 码元。收起面板后停止刷新，重新展开时读取保留的记录。「清空视图」只影响当前来源。

## 从仓库运行

需要 Node.js 22.13+。先在仓库根目录执行以下 PowerShell 命令。全新环境按 [原生构建说明](../BUILDING.md) 编译 KongdesktopShell 和 KongPluginPreview，确保同目录存在 KongPluginHost.exe。默认目录为 `build-artifacts/native-rebuild/component-plugins`，其他构建目录可用环境变量 `KONG_WIDGET_BIN` 指定。

```powershell
Push-Location kong-plugin-sdk
npm ci
Pop-Location
$cli = "kong-plugin-sdk/cli.mjs"
$project = "build-artifacts/my-card"
node $cli init $project dev.local.card --template pulse
node $cli providers
node $cli capabilities
node $cli check $project --json
node $cli capture $project --out build-artifacts/card.png
node $cli preview $project
# 关闭预览窗口后执行
node $cli pack $project --out build-artifacts/card.kong
```

运行 `init` 时使用空目录。生成的 `.kong/` 是编辑器类型定义目录，支持属性补全。`preview` 打开独立窗口并按权限读取本机数据。悬停查看提示，单击某个指标只切换这一项，双击统一切换圆环和条形图。`capture` 输出原生画布 PNG，固定 CPU 38%、内存 67%、GPU 24%，不截取整个桌面。

## 改成单个 CPU 数字

将 `widget.tsx` 换成下面的内容。`manifest.json` 的 `permissions` 只保留 `["system.cpu.read"]`。重新运行 check、capture 和 pack，无需编译客户端。

```tsx
import { kong, widget, useState } from "@kong/widget"

export default widget({ size: [240, 120] }, () => {
  const [over, setOver] = useState(false)
  const value = kong.cpu.usage
  return (
    <panel class="p-4 gap-2 rounded-2xl bg-[#142237]"
      onMouseEnter={() => setOver(true)} onMouseLeave={() => setOver(false)}
      animate={{ scale: over ? 1 : 0.95 }}
      transition={{ type: "spring", stiffness: 280, damping: 24 }}>
      <text class="h-5 text-sm text-[#BAC7DA]">CPU</text>
      <text class="text-3xl text-[#5FE1C0]">{value === null ? "—" : Math.round(value) + "%"}</text>
    </panel>
  )
})
```

`kong.cpu.usage` 在每次渲染中读取本地快照。界面按实际访问跟踪依赖，值不变时跳过脚本更新。读取 `kong.cpu.status` 可判断 loading、ready、unavailable、denied。没有读权限时宿主过滤字段，直接引用未声明权限的属性会在编译时报告。完整名单见 [生成的字段表](schema/fields.md)。

<a id="node-input"></a>

### 给组件的一部分加交互

以 [脉冲源码](examples/pulse/widget.tsx) 为例，Meter 就是复用三次的函数组件。每个 Meter 有自己的悬停状态。父组件把切换这个指标的函数传给它，也可以一次切换全部。想练习时，可以先把上面单个 CPU 示例的第二个 text 换成下面这段，并在 widget 函数中增加一行状态声明。

```tsx
const [detail, setDetail] = useState(false)
```

```tsx
<text class="text-3xl text-[#5FE1C0]" onPress={() => setDetail(old => !old)}>
  {value === null ? "—" : value.toFixed(detail ? 1 : 0) + "%"}
</text>
```

给需要点击的节点加 `onPress` 即可。鼠标按下和松开要在同一项，移出取消。嵌套时优先触发最内层声明对应处理函数的节点。悬停从一个子项移动到另一个子项时，它们共同的父级保持悬停。Windows 双击之前会先产生一次单击，脉冲在双击时清空各项单独设置，再一起切换。

独立桌面组件可以把整个内容区设为可点击区域，无需预留拖动背景。按住左键移动达到 Windows 的拖动阈值时，宿主取消本次单击并移动窗口。窗口边缘仍用于调整大小。右键选择「锁定位置」后仍可点击组件。右上角不再显示关闭按钮，右键选择「关闭组件」即可关闭。SDK 预览窗口沿用原有的窗口操作。

这条命令在原生预览中点击 CPU，然后保存结果。坐标以组件左上角为原点，单位为 DIP。点击没有 `onPress` 的位置会报错。可配合 `--deny gpu` 检查另一项关闭时的行为。

```powershell
node kong-plugin-sdk/cli.mjs capture kong-plugin-sdk/examples/pulse --press 75,118 --out build-artifacts/cpu-pressed.png
```


<a id="layered-card"></a>

### 用层叠卡片练习定位和渐变

SDK 2.5 新增 `stack`、定位属性和线性渐变。[层叠卡片源码](examples/layered-card/widget.tsx) 使用空权限清单，所有界面都由 TSX 定义。点击两张卡片的重叠区域，选择结果随上层卡片变化。点击「切换层级」后再点同一位置，可以验证绘制和点击顺序。

```powershell
$cli = "kong-plugin-sdk/cli.mjs"
$lesson = "kong-plugin-sdk/examples/layered-card"
node $cli preview $lesson
# 关闭预览后再执行
node $cli check $lesson --layout --json
node $cli capture $lesson --press 130,140 --out build-artifacts/warm-card.png
node $cli capture $lesson --keys Tab,Tab,Tab,Enter --press 130,140 --out build-artifacts/teal-card.png
node $cli capture $lesson --size 240x240 --dpi 144 --out build-artifacts/layers-narrow.png
node $cli pack $lesson --out build-artifacts/layered-card.kong
```

| 默认暖霞在上层 | 切换后青绿在上层 |
| --- | --- |
| ![两张渐变卡片叠放](examples/layered-card/preview.png) | ![切换层级后选择青绿卡片](examples/layered-card/selected.png) |

```tsx
import { widget, useState } from "@kong/widget"

export default widget({ size: [240, 120] }, () => {
  const [open, setOpen] = useState(false)
  return (
    <stack class="overflow-hidden">
      <column class="rounded-xl bg-gradient-to-r from-[#125A69] to-[#3A9D8A]">
        <text>默认铺满 stack</text>
      </column>
      <text left={16} bottom={12} zIndex={2} class="w-24 h-6 bg-[#26364D]"
        onPress={() => setOpen(old => !old)}>{open ? "已展开" : "悬浮按钮"}</text>
    </stack>
  )
})
```

| 接口 | 行为 |
| --- | --- |
| `<stack>` | 直接子节点叠放，默认铺满容器。某个方向未指定锚点时，两侧按 0 处理。嵌套容器内部仍可用 Flex。 |
| `position="absolute"` | 在普通 panel、column 或 row 中脱离 Flex 排列。用 left、top、right、bottom 从父容器边缘定位。 |
| `position="relative"` | 保留原本的 Flex 占位，再按锚点偏移。默认值为 relative，stack 的直接子节点始终按 absolute 布局。 |
| `left`、`top`、`right`、`bottom` | 数值单位是 DIP，范围为 -4096–4096。两侧都指定且未固定宽高时拉伸。单侧锚定时通常同时设置宽高。锚点不会自动加上父级 padding。根节点始终使用窗口尺寸。 |
| `zIndex` | 同一父级下按数值从小到大绘制整个子树，相同值保留源码顺序。范围是 -1024–1024 的整数，默认 0。子节点层级限制在各自父级内。 |

鼠标从绘制顺序的末尾查找声明了对应事件的矩形，未声明事件的装饰节点允许点击穿过。Tab 也按当前绘制顺序遍历可见的可聚焦节点。`overflow-hidden` 和 `scrollY` 的矩形裁剪继续生效。改变层级时复用布局，改变锚点时重新布局。圆角背景不裁剪子内容，当前检查报告也不会把主动重叠当成错误。

渐变可用 `bg-gradient-to-r`、`bg-gradient-to-b` 和其他六个方向，配合 `from-*`、可选 `via-*`、`to-*`。也可以显式传入色标，颜色允许带 alpha。

```tsx
<panel class="rounded-xl" background={{
  type: "linear",
  start: [0, 0.5], end: [1, 0.5],
  interpolation: "srgb",
  stops: [
    { offset: 0, color: "#125A69FF" },
    { offset: 1, color: "#3A9D8A80" }
  ]
}}><text>线性渐变</text></panel>
```

每个容器支持一层线性渐变，包含 2–8 个按 offset 升序排列的色标。offset 和归一化起终点均在 0–1 之间，起终点必须不同。默认从左向右，插值默认 `srgb-linear`，可选 `srgb`。渐变属性优先于 class 中的渐变，渐变填充替代实色背景，透明部分显示下面的内容。移除渐变后可恢复 `bg-*` 实色。暂不支持重复、径向、锥形、网格或多层渐变。

`inspect` 和 `check --json` 的 `frames[].paint.linearGradients` 按绘制指令索引报告色标、起终点和插值。纯渐变更新也会产生新的 ops。PNG 和 `check --layout` 由原生画布实际绘制，普通 ops 的背景颜色不能单独表示渐变。画布最多缓存 32 组渐变色标，尺寸、DPI 变化或设备失效时释放对应画刷。

<a id="scroll-list"></a>

### 用六种颜色练习滚动和键盘

[配色练习源码](examples/scroll-list/widget.tsx) 只用本地数组，清单的 `permissions` 是空数组。修改 `colors` 里的名称和十六进制色值，再运行预览就能看见变化。选择仅保存在当前组件实例里，关闭重开会恢复默认值。

```powershell
$cli = "kong-plugin-sdk/cli.mjs"
$lesson = "kong-plugin-sdk/examples/scroll-list"
node $cli preview $lesson
# 关闭预览后再执行
node $cli check $lesson --layout --json
node $cli capture $lesson --wheel 80,72,40 --press 80,72 --dpi 144 --out build-artifacts/sea.png
node $cli capture $lesson --keys Tab,End,Tab,Enter --out build-artifacts/peach.png
node $cli pack $lesson --out build-artifacts/scroll-list.kong
```

| 打开时选中薄荷 | 用键盘选中蜜桃 |
| --- | --- |
| ![前三行和已选颜色](examples/scroll-list/preview.png) | ![滚到末尾并选中第四行](examples/scroll-list/selected.png) |

1. 默认窗口高 220 DIP，列表能显示三行。把鼠标放在第一行，向下滚一格，再单击原处，页脚会显示「已选 · 海盐」。
2. 在新打开的预览里按 Tab，列表边缘出现虚线框。按 End 滚到底，按 Tab 进入可见的第一行，按 Enter 选中蜜桃。焦点在行上时，按 Tab 或 Shift+Tab 循环移动。要重新用方向键翻动列表，可以先按 Escape 清除焦点，再按 Tab 选中列表。
3. 把窗口缩到 180 × 120，顶部会显示已选颜色。紧凑模式隐藏页脚，宽度小于 192 DIP 时还会隐藏色号。

**开发者和客户端各做什么？** 插件用 `offset` 记录从顶部滚过的距离，客户端负责排版、裁剪和点击定位。把下面的代码复制到 `widget.tsx`，默认显示两行，每行 40 DIP。第一次向下滚动时，`offset` 从 0 变为 40，客户端把内容上移一行，只绘制第二行和第三行。

```tsx
import { widget, useState } from "@kong/widget"

export default widget({ size: [180, 96] }, () => {
  const [offset, setOffset] = useState(0)
  return (
    <panel class="p-2">
      <column class="h-20 shrink-0" scrollY={offset}
        onWheel={({ deltaY }) => setOffset(old => Math.max(0, Math.min(40, old + deltaY)))}>
        <text class="h-10">第一行</text>
        <text class="h-10">第二行</text>
        <text class="h-10">第三行</text>
      </column>
    </panel>
  )
})
```

- `scrollY` 接受 0–65536 DIP，自动裁剪容器外的子节点。客户端按实际内容限制绘制偏移，插件也应限制自己保存的值，避免滚到底后往回滚几格才有反应。只需要裁剪时用 `class="overflow-hidden"`。目前裁剪范围是矩形，圆角只影响背景。
- 列表的直接子项在纵向默认不压缩。固定标题或页脚时用 `shrink-0`。单个容器最多 16 个直接子项，整个组件最多 64 个节点。滚动不会减少节点数。
- `onWheel` 收到的 `deltaY` 正值向下，负值向上。Windows 标准滚轮每格 40 DIP。嵌套时由鼠标下最内层声明了该事件的节点处理。
- `onPress`、`onKeyDown`、`onFocus` 或 `onBlur` 让节点默认可聚焦。可用 `focusable={false}` 排除。完全不可见的项会被跳过。回车和空格触发 `onPress`，焦点切换时可用 `onFocus` 和 `onBlur` 改样式。脉冲 把点击绑定在稳定的父容器上，切换图表后仍能继续用键盘。
- `onKeyDown` 只收到方向键、Home、End、PageUp、PageDown。Tab、Shift+Tab、Enter、Space、Escape 由客户端处理。窗口失焦时清除焦点。插件无法监听全局键盘或读取用户输入的文字。
- `capture` 按滚轮、按键、单击的顺序执行，每次从新实例开始，最多 16 个按键。坐标和滚动量用整数 DIP，滚动量非零且绝对值不超过 4096。无对应目标时命令会报错。查看 `layout.labels[].clip` 可获得裁剪框 `[x,y,width,height]`。被容器完全裁掉的文字不进入报告。

<a id="text-layout"></a>

### 让组件适应不同窗口和显示缩放

`kong.viewport.width` 和 `kong.viewport.height` 是当前窗口内容区的宽高，单位是 DIP，即 Windows 的逻辑像素。拖动窗口边缘时，组件会重新执行渲染函数。读取尺寸无需申请数据权限，根面板的缩放动画不会改变这两个数值。

例如，把 `widget.tsx` 改成下面的内容，清单可使用空的 `permissions`，`requires` 填 `["layout.flex", "layout.viewport"]`。

```tsx
import { kong, widget } from "@kong/widget"

export default widget({ size: [260, 96] }, () => {
  const { width, height } = kong.viewport
  const narrow = width < 180
  return (
    <panel class="p-3 gap-1 rounded-xl bg-[#111B2C]">
      <text class="text-left font-bold text-lg truncate">
        {narrow ? "监控" : "系统资源使用情况"}
      </text>
      <text class="text-right font-normal text-sm text-[#9FB2FF]">
        {Math.round(width)} × {Math.round(height)}
      </text>
    </panel>
  )
})
```

文字默认单行、居中、半粗。可用 `text-left`、`text-center`、`text-right` 调整对齐，字重支持 `font-light`、`font-normal`、`font-medium`、`font-semibold`、`font-bold`。加 `truncate` 后，DirectWrite 在空间不足时按字符簇截断并添加省略号。没有加时按矩形裁切。权限状态、金额等重要信息应优先换成短文案或调整布局。

[脉冲](examples/pulse/widget.tsx) 根据窗口尺寸决定布局，切换图表的状态保留在外层。在宽度不足 176 或高度不足 120 时，一行显示一个指标，左边名称可拖动窗口，单击右边的读数或条形图可以切换。其余窗口在宽度不足 280 或高度不足 160 时使用紧凑的仪表盘，更大时使用普通仪表盘。


```powershell
$cli = "kong-plugin-sdk/cli.mjs"
$demo = "kong-plugin-sdk/examples/pulse"
node $cli check $demo --layout --size 140x105 --dpi 144 --json
node $cli capture $demo --size 200x150 --dpi 144 --deny cpu --out build-artifacts/compact.png
node $cli capture $demo --size 240x140 --dpi 120 --press 45,80 --out build-artifacts/pressed.png
```

- `--size` 范围为 80–2048 DIP，默认用组件声明的尺寸。`--dpi` 范围为 96–384，默认 96。144 对应 150%，宽度 200 DIP 的 PNG 有 300 像素。单张图最多 16,777,216 像素。鼠标坐标始终用 DIP。模拟截图不会改 Windows 显示设置。
- `capture` 保存图片并输出这一帧的 `layout`。其中 `labels` 按绘制顺序提供原文、位置、分配宽高、实际字号、字重、对齐、自然宽高和 `trimmed`。所有尺寸都以 DIP 表示。当前只测量非空的 text 节点，仪表内嵌的百分比需要另外看图检查。
- `check --layout --json` 额外启动同目录的 KongPluginPreview.exe，用固定样本检查原生首帧。`frames` 仍是脚本事件回放，`layout` 只对应正常数据的首帧。检查发现 `width`、`height`、`empty-box`、`viewport` 或 `measurement-failed` 时，在 `layout.warnings` 记录原因和对应的文字，退出码为 1。主动省略的文字只标记 `trimmed`。检查点击或拒绝权限的状态请用 `capture` 并查看返回的报告。

<a id="text-measure"></a>

### 让文字决定占用空间

先运行 [文字排版练习](examples/text-layout/widget.tsx)。它是 SDK 的独立示例，无需数据权限。点击“展开全文”后观察正文高度和下方按钮的位置。拖动窗口左右边缘可以看到每行容纳的文字数量变化。

```powershell
$cli = "kong-plugin-sdk/cli.mjs"
$lesson = "kong-plugin-sdk/examples/text-layout"
node $cli preview $lesson
# 关闭预览后再执行
node $cli check $lesson --layout --json
node $cli capture $lesson --press 50,107 --out build-artifacts/expanded.png
node $cli capture $lesson --size 210x240 --dpi 144 --press 50,107 --out build-artifacts/narrow.png
```

| 默认只显示两行 | 点“展开全文”后 |
| --- | --- |
| ![正文限制两行](examples/text-layout/preview.png) | ![正文展开后按钮向下移动](examples/text-layout/expanded.png) |

```tsx
<row class="h-7 gap-2">
  <text fit class="text-lg font-bold">系统提醒</text>
  <text class="text-right text-sm">刚刚</text>
</row>
<text wrap class="text-base text-left line-clamp-2">
  这里可以写一段较长的中文说明，宽度不足时会自动换行。
</text>
```

| 用法 | 布局行为 |
| --- | --- |
| `<text>` | 沿用原来的分配规则。适合频繁更新的百分比，数字变化时相邻控件保持原位。 |
| `<text fit>` | 单行文字参与 Flex 布局。在 row 中按内容申请宽度，在 column 中按内容申请高度。另一方向默认拉伸。 |
| `<text wrap>` | 自动测量换行后的高度，包括连续英文和显式换行。写 `{"第一行\n第二行"}` 可以强制分行。 |
| `class="line-clamp-2"` | 自动开启换行，最多保留两行，超出的内容加省略号。行数范围是 1–8。多行请移除单行用的 `truncate`。 |
| `class="w-0 grow"` | 在 row 中把初始宽度设为零，再分配剩余空间。同一行的三个仪表都这样写就能等宽。用 `grow-2` 可以分配两份剩余空间，支持 0–16。使用时在清单 requires 中加 `layout.grow`。 |

`fit` 和 `wrap` 会把内边距计算在文字外面。显式宽高、父容器空间和 Flex 收缩仍然生效。根节点使用窗口尺寸。内容增加时不会自动扩大桌面窗口。每个 text 最多 96 个 UTF-16 单元，换行符也计入长度。

运行 `check --layout --json` 查看 `layout.labels`。其中 `lines` 是按当前宽度排版后的完整行数，`naturalHeight` 是完整高度，`requiredHeight` 是应用行数限制后需要的高度。主动省略时 `trimmed` 为 true。如果分配的高度连限定行数也放不下，仍会产生 height 警告。文字展开后的报告可通过 `capture --press` 查看。

### 测试用户关闭某个数据源

在「桌面组件 → 性能 → 设置」的独立组件下方找到「数据读取权限」。只显示该组件申请的字段。点击 CPU 开关立即停止向该组件的所有实例发送 CPU 数据，再次开启会弹出确认框。内存、GPU 可以单独控制。每个组件 ID 独立记录选择，重启客户端、升级和手动回滚都会保留。

权限变化会重建该组件的脚本环境，防止脚本继续显示缓存数据。窗口位置、大小保留，`useState`、`useRef` 等内存状态重置。数据无法获取时使用 `null`，只有 `status === "denied"` 才表示权限关闭。真实的 0% 仍然要显示。

```tsx
const value = kong.cpu.usage
const label = kong.cpu.status === "denied"
  ? "读取已关闭"
  : value === null ? "—" : Math.round(value) + "%"
```

通过 `--deny` 模拟关闭某些权限，不会修改客户端设置。多项用逗号分隔。

```powershell
node kong-plugin-sdk/cli.mjs capture kong-plugin-sdk/examples/pulse --deny cpu --out build-artifacts/denied.png
node kong-plugin-sdk/cli.mjs preview kong-plugin-sdk/examples/pulse --deny cpu,gpu
```


### 声明组件需要的能力

运行 `node kong-plugin-sdk/cli.mjs capabilities` 查看当前 SDK 声明的接口版本、通信协议、节点和功能。客户端启动插件时另行与实际 Rust 宿主核对协议与能力。包清单可选填 `"requires": ["input.hover", "animation.springScale"]`。这里声明必需功能，数据权限仍由 `permissions` 声明。SDK 编译器自动声明当前桥接所需的增量场景、文字、裁剪、导航、定位、渐变、Grid、图片、Canvas、材质、帧时钟、采样时间和包完整性能力。使用节点事件时在清单中加入 `input.node`，使用窗口尺寸时加入 `layout.viewport`。新包需要同步更新客户端、预览和 KongPluginHost.exe。不要把不需要的示例能力留在清单里。遇到不兼容时，在安装和启动阶段拒绝执行。

### 当前能力与限制

- TSX 入口可定义子组件，支持 `useState` 和 `useRef`，可相对导入 src 下的 TS/TSX 模块。外部仅允许 `@kong/widget`。脚本没有浏览器 DOM、Node 文件系统或网络。样式使用 Weaver 语法的子集，支持间距、宽高、圆角、实色与线性渐变背景、文字颜色与字号。布局支持 Flex、Grid、stack、相对与绝对定位。文字支持单行、多行、字重、对齐及省略号。
- 交互节点支持 `onPress`、`onDoublePress`、`onMouseEnter` 和 `onMouseLeave`，命中范围为按当前缩放计算的布局矩形。仅根 panel 支持缩放动画。`scale` 为 0.5–1.25，弹簧刚度 10–1000，阻尼 4–80。超出窗口的部分会被裁剪。ring 和 bar 的 `durationMs` 为 0–2000，曲线见 [类型声明](src/index.d.ts)。滚轮、焦点和导航键见[配色练习](#scroll-list)。
- `inspect <项目>` 与 `check <项目> --json` 回放固定事件，输出订阅字段与绘制指令。ops 为 null 表示无需提交新的绘制列表。动画正在进行时，即使数据相同也可能输出新帧。检查直接运行宿主，适用于自己编写或已审阅的项目。
- 普通包最多 1 MiB，TSX 源码最多 32 KiB。保留场景预算为 32 KiB，单次提交最多 35,000 字节，最多 64 个节点、每容器 16 个子节点、深度 8，文本最多 96 个 UTF-16 单元。源码、脚本、清单、尺寸、资源、材质、许可及来源摘要随包保存。SHA-256 校验用于发现内容损坏，发布者身份需另行验证。只安装可信本地包。

## Grid、包内图片与材质

[山野画廊](examples/gallery/widget.tsx) 演示三列缩略图、点击选择、图片适配和透明度。图片来自包内 `assets/`，不读取外部文件或网址。

```tsx
<grid columns={["1fr", "2fr"]} rows={[30, "1fr"]} class="gap-2">
  <text columnSpan={2}>画面</text>
  <image src="assets/mountains.png" fit="cover" opacity={0.8} class="rounded-xl" />
  <text>说明</text>
</grid>
```

轨道支持 DIP 数值、`"auto"` 和正数 `"1fr"`。最多 8 列及 8 条显式行，自动排布最多 16 行。`columnStart`、`rowStart` 从 1 开始，`columnSpan`、`rowSpan` 表示跨轨道数量。分数轨道的最小宽高为零，长文本需要换行或省略。Grid 沿用 16 个直接子项和全局节点预算。

图片的 `fit` 可选 `contain`、`cover`、`stretch`，默认 `cover`。`opacity` 为 0–1，`rounded-*` 控制图片圆角。仅支持静态 PNG，每张最多 256 KiB、1024×1024，最多 8 张，文件合计 512 KiB，解码像素合计 4,194,304。目录名和文件名只用小写 ASCII 字母、数字、下划线与短横线，扩展名为 `.png`。不支持路径跳转、符号链接、Windows 保留设备名和 APNG。Rust 在沙箱首帧前校验并解码，原生画布按目标 DPI 缓存缩放结果。

```tsx
export default widget({
  size: [300, 180],
  material: {type: "glass", fallback: "#142832ee"}
}, () => <panel class="p-4"><text>系统信息</text></panel>)
```

材质配置使用字面量。`type` 可选 `glass` 或 `none`，`fallback` 支持 RGB/RGBA 十六进制。

新建的独立桌面插件和首次启用前选好插件的性能窗口默认使用「无材质」。恢复默认设置也会回到「无材质」。已有窗口沿用保存的选择。无材质时，宿主不绘制玻璃或回退底色，插件自己绘制的背景、图片仍会显示。要让桌面透出来，请把根面板背景留空或设为透明。

启用宿主材质后，玻璃不可用时会使用回退颜色。声明 `type: "none"` 的包在预览中使用回退颜色。PNG 捕获仍使用回退颜色。Dock 和灵动岛插件沿用各自容器的材质规则。

![包内图片和 Grid](examples/gallery/preview.png)

## Canvas、采样历史与固定时间回放

[趋势实验室](examples/trends/widget.tsx) 用 `kong.sampleTime` 建立最近一分钟的有界历史，最多 120 个样本。相同读数带来新时间戳时仍会更新，`null` 保留断线。该时间戳单位为毫秒，Canvas 的 `frame.time`、`frame.delta` 单位为秒。

```tsx
<canvas viewBox={[240, 100]} fps={30} draw={(ctx, frame) => {
  ctx.fillRect(0, 0, 240, 100, "#142832")
  ctx.beginPath()
  ctx.moveTo(10, 80)
  ctx.quadraticCurveTo(120, 10, 230, 60)
  ctx.stroke("#73E0C2", 2)
  ctx.fillCircle(20 + 10 * Math.sin(frame.time), 30, 4, "#fff")
}} />
```

不填 `fps` 时，只在组件数据或状态变化时重新绘制。填入 1–144 的整数可请求连续帧，超过 60 时需要 `canvas.highRefresh`，0 关闭连续帧。隐藏窗口停止调度，恢复后继续。持续 Canvas 动画每帧执行受限 JS 回调，仪表和根弹簧动画由渲染侧执行。采样频率与 Canvas 帧率独立。

支持路径、直线、二次及三次曲线、填充、描边、矩形、圆、线性渐变、save/restore、平移、缩放、旋转、仿射变换及路径裁剪。颜色支持 `#RGB`、`#RRGGBB`、`#RRGGBBAA`。`viewBox` 每边为 1–2048，绘图 JSON 最多 24 KB，每次最多 128 个绘制项，save 和裁剪深度均为 8。每组最多 32 条子路径，全帧合计最多 4096 点，裁剪路径也计入预算。Rust 独立校验所有绘图内容。

曲线使用固定分段近似。描边宽度在任意非均匀变换下暂不完全遵循浏览器 Canvas 规则。节点可用 transform、clipPath 和 animate，Canvas 内部变换作用于自身路径。

```powershell
$cli = "kong-plugin-sdk/cli.mjs"
$demo = "kong-plugin-sdk/examples/trends"
node $cli capture $demo --samples "$demo/samples.json" --at 60000 --out build-artifacts/trends.png
node $cli capture $demo --at 1000 --background edf2f7 --out build-artifacts/frame.png
node $cli preview $demo
```

`--samples` 接受按时间升序的 JSON 数组，元素为 `{"time": 1000, "data": {"cpu": 38, "memory": 67, "gpu": 24}}`。时间和读数会通过同一宿主路径回放，`null` 表示缺样。`--at` 为 0–86,400,000 毫秒，不能早于最后一条样本。相同输入和固定时间用于生成可重复截图。

![按采样时间绘制的趋势，缺样断线](examples/trends/preview.png)

[悬浮监控球](examples/orb/widget.tsx) 复用 CPU、内存、GPU，在收起时显示单个仪表，移入或点击后展开。小窗口保持单指标布局，点击切换指标。根 panel 使用原生弹簧缩放，展开内容由 TSX 条件渲染。

| 收起 | 展开 |
| --- | --- |
| ![收起的监控球](examples/orb/preview.png) | ![三个指标展开](examples/orb/expanded.png) |

## 开发热更新与视觉验收

```powershell
node kong-plugin-sdk/cli.mjs dev build-artifacts/my-card
node kong-plugin-sdk/cli.mjs test kong-plugin-sdk/examples/gallery --matrix --out build-artifacts/gallery-check
node kong-plugin-sdk/cli.mjs test kong-plugin-sdk/examples/gallery --matrix --out build-artifacts/gallery-new --baseline build-artifacts/gallery-check
```

`dev` 只监听当前项目的 TSX、src、清单、LICENSE、source-info 和 assets。编译及原生首帧检查成功后重启这一预览。失败时保留当前预览，Ctrl+C 清理自己启动的进程。它不替换已安装的桌面实例。

默认矩阵包含声明尺寸、240×240、80×80，96/144/192 DPI、明暗背景，以及每项权限关闭的场景。每项保存组件 PNG、文字测量和结果，目录内的 `report.json` 汇总。基线比较容许单通道误差 2，超出该误差的像素比例最多 0.1%。这属于回归检测，风格、重叠和图片内容仍需看图检查。

`--scenarios file.json` 可指定 1–64 个场景，每个包含唯一 `name`、`width`、`height`、`dpi`，可选 `background`、`denied`、`samples`、`at`、`keys`、`press` 和 `wheel`。尺寸及输入单位沿用 capture。

## 二次创作和源码完整性

```powershell
node kong-plugin-sdk/cli.mjs remix build-artifacts/gallery.kong build-artifacts/my-gallery --id dev.local.my-gallery
node kong-plugin-sdk/cli.mjs pack build-artifacts/my-gallery --out build-artifacts/my-gallery.kong
```

派生副本需要新 ID，版本重置为 1.0.0，保留 PNG 原始字节、完整 LICENSE 和最多 8 项来源链。完整许可预算为 64 KiB，含随包的第三方声明。来源存为 `source-info.json`，包含原组件 ID、名称与版本。作者需确认原许可允许修改和再分发。`edit` 保持原 ID，用于继续维护同一组件。

新包包含逐文件 SHA-256，覆盖清单、入口及模块源码、编译脚本、配置、许可、来源和图片原始字节。CLI 与原生目录解析都会验证。旧包未声明该能力时仍可读取。摘要不证明发布者身份，也不证明源码与编译脚本行为一致。

### 把组件拆成源码模块

[画廊的数据模块](examples/gallery/src/scenes.ts) 用于复用场景配置，入口通过 `import { scenes, fits } from "./src/scenes"` 导入。src 下可放最多 16 个 `.ts` / `.tsx`，每个最多 16 KiB，入口与模块总计最多 64 KiB，入口仍限 32 KiB。路径使用小写 ASCII 字母、数字、下划线和短横线，支持子目录及相对静态导入。全部模块参与类型和权限检查，并随包提取。

模块不支持外部依赖、动态导入、引用指令、符号链接或自定义构建钩子。类型导入也需要来自 SDK 或包内模块。开发工具不执行项目 package.json 脚本。

## 本地 MCP

```powershell
node kong-plugin-sdk/mcp.mjs --workspace E:/projects/Kongdesktop/build-artifacts/widgets
# 仅在需要允许安装工具时指定一个配置目录
node kong-plugin-sdk/mcp.mjs --workspace E:/projects/Kongdesktop/build-artifacts/widgets --profile E:/temporary/kong-profile
```

工作目录需已存在。服务仅使用 stdio，复用 CLI，不启动 HTTP 端口。工具包括 capabilities、list、create、read、write、check、capture、pack、edit/remix、test、profile。只有启动时显式提供 `--profile` 才公开 install、rollback。MCP 未自动写入任何个人 AI 客户端配置。

文件路径限制在所选 workspace，拒绝目录逃逸和符号链接。read/write 仅开放 widget.tsx、src 模块、manifest.json、LICENSE、source-info.json 和合规 PNG。工具不执行项目自定义脚本，不开放任意命令或外部文件读取。capture 返回组件图片与布局，默认使用模拟数据。

## 性能基线

独立 SDK 已包含 `KongPluginBenchmark.exe`，可直接运行 [SDK 性能测试示例](README-SDK.md#性能测试)。从源码构建时，先编译 `KongPluginBenchmark` 目标。

```powershell
cmake --build build-artifacts/native-rebuild/component-plugins --parallel 8 --target KongPluginBenchmark
node kong-plugin-sdk/cli.mjs profile kong-plugin-sdk/examples/pulse --matrix --frames 30 --out build-artifacts/widget-evidence/pulse-profile.json
```

矩阵分别创建 1、5、10、20 个隔离实例，覆盖静态、数据更新、原生动画和隐藏。报告包含批量首帧、CPU、工作集、请求数、IPC 字节、提交、布局、重绘、采样以及帧和绘制耗时 P50/P95。

当前后端为 96 DPI 的 Direct2D 软件路径。使用固定时间推进，帧耗时包含等待调度，不能直接解释为显示器 FPS。工作集相加包含共享页，CPU 使用 Windows 进程时间的采样精度。`gpu` 为 null，未测 GPU 使用率或比较 Vello/wgpu。基线用于复现与定位，尚无后端性能提升结论。

## 安装与再次编辑

1. 打开本次构建的 `KongdesktopShell.exe`。进入「桌面组件 → 性能 → 设置 → 本地插件 → 安装插件」，选择 `card.kong`，核对读取权限。客户端和 CLI 安装、回滚均在 AppContainer 中测试数据为空时的首帧。渲染失败不会覆盖旧包。CLI 需要同目录的 KongPluginPreview 和 KongPluginHost。
2. 找到新组件名称，点「添加到桌面」。独立窗口不占用原生性能实例。每包最多 4 个窗口，合计最多 16 个。拖动、缩放、锁定和关闭沿用原生窗口。每个实例单独保存，重启恢复已启用的实例。
3. 继续编辑项目或用 `node $cli edit build-artifacts/card.kong build-artifacts/card-copy` 提取源码到新目录。升级同一组件时递增清单版本，重新打包安装。设置页提供回滚和卸载。卸载停止实例，位置偏好保留在配置目录。为另一份副本更换 ID，例如 `dev.local.card2`。
4. AI 创作时可让助手读取 [Kong Widget Skill](../kong-skills/kong-widget/SKILL.md)，也可连接下述本地 MCP。当前插件包不支持上传商城。

视觉设计通过 `kong-design-router` 选读。运行 `node $cli skills "像素风 动效" --json`，从 `result` 选择条目，再用 `node $cli skills --read "<id>" --json` 获取原文和来源。MCP 的只读工具 `kong_skills` 分别使用 `query` 和 `id`，仅接受登记的技能 ID。独立 SDK 的技能目录在 `cli.mjs` 同级的 `kong-skills/`。

### 升级保护

从客户端升级正在运行的独立组件时，先用空数据测试首帧。通过后有 30 秒观察期。如新版本在此期间启动失败或收到实际数据后运行失败，宿主核对当前包、备份和权限，再尝试恢复原版本并重新打开已启用的实例。每次升级最多尝试一次。无法验证备份或回退会增加有效权限时，保留当前包并提示手动处理。

首次安装、没有运行实例的升级、CLI 直接写入、客户端重启后及观察期结束后均不自动回滚。观察期内手动改变权限或版本会结束此次观察。可在「本地插件」中手动回滚并审核所需权限。

## 维护与回归

```powershell
node kong-plugin-sdk/src/generate.mjs --check
node --test --test-concurrency=1 kong-plugin-sdk/cli.test.mjs kong-plugin-sdk/mcp.test.mjs kong-plugin-sdk/src/*.test.mjs native-rebuild/ui/tests/widget-plugins.test.js native-rebuild/ui/tests/native-performance.test.js
cargo test --manifest-path kong-render/Cargo.toml --locked
$bin = "build-artifacts/native-rebuild/component-plugins"
ctest --test-dir $bin -R "widget-canvas-test|widget-plugin-test|performance-session-test|desktop-performance-test" --output-on-failure
node kong-plugin-sdk/cli.mjs pack kong-plugin-sdk/examples/pulse "$bin/pulse.kong"
& "$bin/kongdesktop-widget-plugin-test.exe" "$bin/pulse.kong"
```

原生测试使用临时配置。缺少已编译的宿主或预览程序时，Node 测试会跳过对应集成用例。修改 `schema/fields.json` 后先运行 `node kong-plugin-sdk/src/generate.mjs`，再补充实际采样映射并重建。

## SDK 2.8.1 天气元数据

声明 data.weatherDetails 后，可通过 kong.weather 读取 cityName、source、updatedAt、isDay 和 stale。继续使用 weather.read 权限。宿主共享 MET Norway 服务，插件不需要密钥或网络能力。


## 通用 GPU 渲染与原生粒子

新版 Windows 宿主默认采用 `auto`。普通文字、图片、路径、关键帧和旧 Canvas 组件都可使用 GPU 绘制，无需声明新权限或重新打包。通过「插件中心 → 运行诊断」查看实际路径、提交次数和缓存命中。Dock 与灵动岛使用混合合成，部分过渡、倒影、设备故障或显存预算不足时使用软件回放。脚本、布局与校验仍由 CPU 处理。

在启动 Shell 或预览前设置 `$env:KONG_WIDGET_PRESENTER = 'software'` 可禁用硬件加速。`dcomp` 用于强制核验 GPU 截图，实时窗口遇到故障仍可回退。使用 `Remove-Item Env:KONG_WIDGET_PRESENTER` 恢复默认模式。`KONG_WIDGET_PATCH_WIRE=0` 单独关闭增量传输。

`examples/winter-particles` 需要支持 `paint.particles` 的新版宿主，软件回退显示 `fallbackImage` 指定的包内 PNG。旧宿主无法导入使用新节点的包。

```tsx
<particles preset="winterTree.v1" fallbackImage="assets/tree0.png"
  count={41936} snowCount={1070} seed={2412} rotationSpeed={0.094}
  dragRotate yaw={angle} burstId={wave} paused={paused}
  bloom={{intensity:1,levels:4}} onPress={()=>burst(n=>n+1)} />
```

每组件最多一个粒子节点，不接受子节点。`count` 为正整数，与 `snowCount` 合计最多 65,536。`seed` 和 `burstId` 为无符号 32 位整数。改变 `burstId` 触发散开。`yaw`、`tilt` 以弧度计，`rotationSpeed` 为每秒弧度。`bloom.intensity` 为 0 至 3，采样层级固定为 4。`dragRotate` 默认关闭，开启后可拖动节点中央 58% 宽度内的区域调整视角，边缘仍可用于移动桌面组件。纯粒子动画不需要 Canvas `fps`。

## Three.js 与 WebGL 桌面组件

独立桌面组件和交互预览器通过 WebView2 的合成控制器呈现场景。将页面、Three.js 模块和模型资源放进项目的 `web/` 目录，将静态占位图放在 `assets/`。使用同一构建的 Shell、PluginHost 和 PluginPreview。运行实时页面需要 Windows WebView2 Runtime 和可用的 WebGL 上下文。

```tsx
<webScene source="web/index.html" fallbackImage="assets/still.png" fps={30}
  input={{pointer:true,wheel:true,dragHeight:88}} uniforms={{speed:0.42}} />
```

场景是最上层的矩形叶节点，放在绘制顺序的最后。每个组件最多一个场景，不与 `gpuScene` 或粒子层混用。需要叠在模型上的文字和按钮可放在场景 HTML 中。原生变换、局部裁切、透明度效果或后续原生绘制命令会使此层使用占位图。

鼠标左键和滚轮按需开启。`input.dragHeight` 指定顶部可拖动区域的高度，取 0 至 96 的整数，单位为 DIP，默认为 0。未锁定的桌面组件可通过拖动该区域移动，也可按住 Shift 在场景内拖动。从模型区开始的旋转即使经过标题区也会继续。请将页面内可点击的按钮放在拖动区之外。

在 `webScene` 节点本身添加 `class="rounded-3xl"` 可设置 24 DIP 圆角。实时合成层、鼠标命中面和占位图共用节点的圆角半径。需要露出桌面时，父容器应保持透明。

页面用相对路径导入本地模块。宿主在页面加载完成及参数变化时发送 `kong.webScene` 消息，页面负责按 `fps` 调度帧和应用 `uniforms`。帧率范围为 0 至 60，默认 60。示例在 0 时仅按需重绘。参数最多 32 个，值可以是布尔值、有限数字或不超过 4096 UTF-8 字节的字符串。

需要网页透明区域显示桌面时，在组件的 `manifest.json` 的 `requires` 中加入 `"paint.webSceneTransparent"`，并将网页背景设为透明。未声明的组件保持原有不透明背景；此能力需要支持它的客户端版本。

```js
const host = window.chrome?.webview
host?.addEventListener("message", ({data}) => {
  if (data?.type === "kong.webScene") updateSettings(data.fps, data.uniforms)
})
// 放在 Three.js 场景和相机初始化完成之后
try {
  renderer.render(scene, camera)
  if (!renderer.getContext().isContextLost()) host?.postMessage("kong.webScene.ready")
} catch (error) {
  host?.postMessage("kong.webScene.failed")
}
```

将 `updateSettings` 替换为页面自己的更新函数。首次成功绘制后发送一次 ready。页面初始化或上下文丢失时可发送 failed。宿主在收到 ready 前、WebView2 不可用或场景失败时显示 `fallbackImage`。离线 `capture` 和 `--verify` 走静态路径。运行 `KongPluginPreview.exe my.kong --verify-web` 可单独检查页面首帧通知和原生合成层挂载，15 秒内没有收到通知会失败。此检查依赖页面如实报告首帧。

`web/` 最多 128 个文件，单文件最多 8 MiB，合计最多 16 MiB。完整包上限 24 MiB，移除 Web 资源后交给 QuickJS 的包上限 1 MiB。文件名使用小写字母、数字、下划线或短横线，资源路径必须与包内路径精确匹配。支持 HTML、JS、MJS、CSS、JSON、GLB、glTF、BIN、PNG、JPEG、WebP、SVG、WOFF 和 WOFF2。资源参与完整性校验，拒绝符号链接、嵌入页面和 HTML 中的远程 URL。页面使用独立来源，宿主从内存提供包内资源，禁用下载、弹窗、权限请求和管理页桥接。请只安装可信组件。

完整示例见 [潮汐棱镜](examples/three-webgl-probe/README.md)。

## 自定义原生 GPU 场景

在独立 SDK 目录执行以下命令。旧宿主需要同步更新，`capabilities` 应列出 `paint.gpuScene`、`package.gpuResources`、`gpu.materialGraph` 和 `gpu.postprocess`。桌面端的 `KongdesktopShell.exe`、`KongPluginHost.exe`、`KongGpuCompiler.exe` 需来自同一构建。

```powershell
node cli.mjs init ./my-tree dev.sample.noel --template gpu-noel
node cli.mjs check ./my-tree
node cli.mjs preview ./my-tree
node cli.mjs capture ./my-tree --transparent --at 2400 --out tree.png
node cli.mjs capture ./my-tree --press 320,400 --at 950 --transparent --out expanding.png
node cli.mjs capture ./my-tree --press 320,400 --press 320,400 --at 1250 --transparent --out returning.png
node cli.mjs pack ./my-tree --out tree.kong
.\KongPluginBenchmark.exe tree.kong 4 120 gpuScene
```

另一个模板 `gpu-wave` 使用索引网格、深度测试和正弦波顶点位移。`generate.mjs` 只在制作时运行。修改生成器后，从 SDK 目录执行 `node ./my-tree/generate.mjs`。打包、编辑或加载组件都不会执行生成器。`edit` 和 `remix` 保留 `gpu.json` 及 TSX，生成器源码需单独保存。

```tsx
<gpuScene source="main" fallbackImage="assets/still.png" fps={60}
  input={{pointer:true}} uniforms={{expansion:open?1:0}}
  transitions={{expansion:{durationMs:1800}}} onPress={()=>toggle(v=>!v)} />
```

每个独立窗口支持一个 `gpuScene` 或旧 `particles` 叶节点。指定 `material:{type:"none",fallback:"#00000000"}` 并省略根容器底色可保留透明度。`fps` 默认 60，范围 0–60，设为 0 时停止连续时间，参数缓动可临时唤醒。过渡使用 smoothstep，中断后从当前值继续。悬停坐标由原生窗口更新。`capture --press` 可指定两次，`--at` 表示最后一次点击后的采样时间，前一次按已完成处理。

### gpu.json 版本 1

- 根对象包含 `version:1`、`buffers` 和 `scenes`。名称以小写字母开头，其余字符可用小写字母、数字、下划线和连字符，最长 48 个字符。资源以紧凑 JSON 字符串放入包的 `gpu` 字段，完整性摘要覆盖其 UTF-8 字节。脚本启动包只有 `gpuCatalog` 参数表。
- 最多 32 个 Base64 缓冲区，原始总量 4 MiB。含 GPU 资源的包最多 8 MiB，脚本启动包和普通包最多 1 MiB。最多 8 个场景。每个场景需要 `uniforms` 和 `draws`。最多 16 个标量参数，每项声明 `min`、`max`、`default`，范围 ±1e6。参数补丁中的单个 GPU 节点描述最多 4096 字节。
- 每个 draw 指定 `kind` 为 `points` 或 `triangles`，`buffer` 为资源名。`stride` 为每个点或顶点占用的字节数，16 至 128，按 16 对齐。数据使用小端 float32，`attr(0)` 读取第一个 float4。索引网格额外指定 `indices` 和 `indexType`，支持小端 `u16` 或 `u32`。`blend` 可用 `add`、`alpha` 或 `opaque`，`depth` 布尔值控制深度测试及写入。按声明顺序绘制。
- `vertex`、`fragment` 各自是按依赖顺序排列的数组。每个节点由操作名和参数构成。算术参数是对同一阶段更早节点的零基引用。`["const",0.5]`、`["attr",0]`、`["uniform","gain"]` 的参数为字面量。`["swizzle",0,"xyz"]` 选取分量。`src/gpu-graph.mjs` 提供构造器，自动将数值转换为常量并对相同表达式去重。
- 两个阶段都可读取 `time` 秒、`viewport` 物理像素和 `pointer`，后者依次表示局部坐标 x、y，是否在内和是否按下。中心为原点，右上角为 (1,1)。支持 `vec`、`swizzle`、四则运算、`dot`、`cross`、`min`、`max`、`pow`、`step`、`sin`、`cos`、`abs`、`frac`、`floor`、`sqrt`、`exp`、`saturate`、`normalize`、`length`、`mix`、`clamp`、`smoothstep`。
- `position` 和 `color` 引用顶点阶段的 float4，分别表示 D3D 齐次裁剪坐标和直通 RGBA。点的 `size` 引用标量像素直径，`maxSize` 默认 16，最高 192。三角形可用 `uv` 引用 float2。片元阶段可读 `color` 和 `uv`，点的 UV 范围为 ±1。`output` 引用片元阶段的 float4，宿主负责预乘。可选 `post` 包含四项 `bloom` 权重（每项 0–2）和 `exposure`（0–8，0 关闭指数色调映射）。
- 每场景最多 32 个 draw，点展开后合计最多 100,000 个三角形，点数上限 65,536，所有点的 `count × maxSize²` 之和不超过 32,000,000。每包最多 8 个不同程序，每个程序两个阶段共 256 个节点以内，片元最多 64 个。编译器进程限时 3 秒，内存上限 128 MiB。包不能指定任意 HLSL 或外部字节码。

软件模式使用 `fallbackImage`。动态逐像素穿透沿用原有软件回退。当前后处理支持 HDR 多级辉光和色调映射，暂未开放任意渲染通道、动态大缓冲区上传、纹理采样或嵌入式插槽。`gpuScene` 基准支持 1–8 个实例，预热 3 秒后统计每实例提交频率。GPU 时间来自异步 D3D11 时间戳，无可用读数时返回 null。工作集、预算预留和显示器实际刷新分别计量。

## 桌宠、游戏和模型导入

运行 `node cli.mjs init my-pet dev.example.pet --template game-pet`，或给 MCP 的 `kong_create` 传入 `template: "game-pet"`。完整示例见 [NORI](examples/patrol-bot/README.md)。在原生工具目录运行 `KongPluginPreview.exe my-pet.kong --pet` 可试用透明桌宠，预览不写入正式配置。

`widget` 配置中的 `game.hz` 提供默认步频，缺省 30。`game.space` 设为 `"roam"` 时声明 `desktop.roam`，用户聚焦后以 F8 显式启动，锁定时不可启动。脚本可读取方向和相对工作区。宿主负责移动、折返及归位。

- `useGameLoop(({time,dt,keys,pointer,direction})=>{}, hz)` 的时间单位为秒。每个回调按 1 至 60 Hz 独立累计，每帧最多补五步。按稳定次序注册。隐藏后恢复会清除累积时间。游戏用 `pointer.focused` 决定是否暂停，桌宠可继续待机。
- `useKeyboard().down(code)` 读取当前窗口的 WASD、四个方向键、Space、Enter、KeyR 和 KeyP。字母键使用 `KeyA` 等编码。失焦清空按键。`usePointer()` 提供窗口内 DIP 坐标、按下、是否在窗口内和焦点状态。按住 Shift 可交由桌面宿主拖动窗口。
- `setHitRegions([{x,y,width,height}])` 在渲染中定义至多 24 个圆角矩形，坐标绝对值不超过 8192。桌面 GPU 窗口把其余部分留给下层应用。空列表恢复默认命中。
- `playTone(hz,ms,volume)` 支持 80 至 4000 Hz、10 至 400 毫秒和 0 至 100 音量。每次提交取最后一个请求，只在获得焦点时发声。每个实例只有一个声部。
- `stepBody(body,dt,bounds,gravity,bounce)` 原地更新带 `vx` 和 `vy` 的矩形。`overlaps(a,b)` 判断矩形交叠。`createBehavior(initial,transitions)` 返回带 `state` 和 `send(event)` 的状态机。
- `node tools/split-sprites.mjs sheet.png 64x64 my-pet/assets/run` 按行切出 PNG，生成的帧表要放在项目 `assets` 外。整个包最多 8 张 PNG，包括回退图。`<Sprite frames={paths} fps={8}/>` 接受包内图片路径。

## 通用 3D、物理和桌面交互

在 SDK 根目录安装依赖后执行以下命令。`scene` 模板演示两个独立的带贴图模型、浮动动画、点击弹跳、按住旋转和滚轮缩放。`game-pet` 模板演示桌宠和完整的接金币小游戏。

```powershell
npm ci
node cli.mjs init my-scene dev.example.orbit --template scene
node cli.mjs import-model my-scene my-scene/scene.json
node cli.mjs check my-scene --layout
node cli.mjs preview my-scene
node cli.mjs pack my-scene orbit.kong
node cli.mjs init my-pet dev.example.pet --template game-pet
node cli.mjs pack my-pet pet.kong
.\KongPluginPreview.exe pet.kong --pet
```

### 模型转换

单个模型可用 `node cli.mjs import-model my-scene ship.glb`，实体名为 `model`。多模型请修改 `scene.json`，模型路径相对该文件解析。`position` 为场景单位，每个模型以初始包围盒中心为原点，最长边归一到 2 后应用 `scale`。转换会更新 `gpu.json`、`model-report.json`。在有 Windows 预览工具的 `scene` 模板中还会覆盖 `assets/still.png`，请将自有回退图改用其他文件名。保留 `model-info.json` 的机器人项目使用原有专用单模型转换器。

```json
{"sampleHz":15,"models":[{"id":"ship","file":"ship.glb","position":[0,0,0],"scale":1},{"id":"rock","file":"rock.obj","position":[1,0,0],"scale":0.3}]}
```

- 推荐使用 glTF 2.0 或 GLB。支持本地或内嵌的 PNG/JPEG 基色贴图、顶点颜色、UV 变换、基础方向光、环境光和无光照材质。外部贴图和缓冲区需要位于模型目录内。OBJ 支持基础 MTL。FBX 只做尽力转换，复杂材质、约束和贴图建议先导出为 GLB。未提供完整 PBR 和逐帧透明排序。
- 动画由离线工具对节点、蒙皮和形变结果采样，运行时 GPU 插值。切换时从上一个姿态淡入，可暂停、跳转、调速。没有运行时骨骼编辑或独立表情滑杆。报告会列出实际采样率、片段名和警告。
- 每场景至多 12 个实体、32 个绘制批次、16 张纹理，每模型最多 24 个片段、4096 帧。模型资源 v2 允许 16 MiB 解码数据、24 MiB 包体、256 个参数。脚本启动包仍限 1 MiB。旧版 GPU 资源继续使用原有配额。

### 在组件中控制场景

`useScene()` 保持实例，跟随 `game.hz` 自动推进和重绘。手动控制可使用 `createScene()` 并自行调用 `step(dt)` 和刷新。相机角度和实体旋转均用弧度，时间用秒。`scene.pick(x,y,width,height)` 使用图层局部坐标和全部姿态的部件包围盒，返回最近命中的 `{id,part,depth}` 或 `null`。透明边缘和动作空隙可能误命中。窗口穿透由 `setHitRegions` 单独控制。

```tsx
import {widget,useScene,useGameLoop} from '@kong/widget'
export default widget({size:[420,300],game:{hz:30}},()=>{
  const scene=useScene(),ship=scene.entity('ship')
  scene.light.ambient=.45
  useGameLoop(({time,keys})=>{
    ship.set({ry:time%6.283,scale:.9})
    if(keys.pressed('Space')&&ship.clips.length)ship.play(ship.clips[0],{fade:.25})
  })
  return <stack><gpuScene {...scene.props} fps={30} fallbackImage="assets/still.png" class="w-[420px] h-[300px]"/></stack>
})
```

### 物理与输入

`createPhysics2D` 使用 Planck，`createPhysics3D` 使用 cannon-es，编译时按需引入。用 `useState(()=>createPhysics2D())` 保持世界。盒子用完整边长，圆和球用半径，`mass:0` 表示静态，`sensor:true` 只检测重叠。`world.step(dt)` 返回 `begin` 和 `end` 事件，每次最多 128 个。建议 30 或 60 Hz，每次最多 8 个子步，每个世界最多 64 个物体和 64 个距离约束。`world.distance(a,b,length)` 返回解除函数。`ray` 返回最近物体编号或 `null`。随机序列可以用 `seededRandom(seed)` 复现。

```ts
const world=createPhysics2D([0,-9.81])
world.add({shape:'box',position:[0,-.5],size:[10,1],mass:0})
const ball=world.add({shape:'circle',position:[0,2],size:.25,restitution:.8})
world.impulse(ball,[1,2])
const contacts=world.step(1/30)
const [x,y]=world.read(ball).position
```

在 `useGameLoop` 回调里使用 `keys.down/pressed/released(code)`、`pointer.down/pressed/released/cancelled`、`pointer.dx/dy` 和 `pointer.wheel`。滚轮向下为正，单位为刻度。一次采样间隔内的同类按键边沿合并，每个循环只消费一次，失焦清空。`workArea` 在巡游期间为相对窗口左上角的工作区矩形，单位为 DIP，其他时间为 `null`。F8 启动后宿主在后台尝试读取最多 256 个桌面图标的匿名位置，优先从图标上方通过。读取失败、超时或整列无空位时沿工作区底边走。脚本无法读取图标名称、路径或自行启动巡游。
