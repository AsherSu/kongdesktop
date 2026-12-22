---
name: kong-widget
description: 在 Kongdesktop 项目中用 TypeScript 和 TSX 创建、修改、预览或打包本地原生桌面组件。适合用自然语言重新设计布局、数据显示、悬停动画、单击、双击、滚动与键盘导航。
---

下文命令以仓库根目录为工作目录。使用解压后的 SDK 时，在 `cli.mjs` 所在目录执行命令，并去掉路径中的 `kong-plugin-sdk/` 前缀。确认需求是创建、修改现有工程，还是从已授权的源码包派生新组件。沿用用户指定的路径和组件 ID。不要为单个组件改动 C++ 或服务端。

## 画面与动画设计

需要原创插画、明确画风或场景重设计时，先读取 `../third-party/create-game-assets/SKILL.md`，制定美术方向、画面分层、材质和资产来源。静态视觉目标与构图使用 `../third-party/canvas-design/SKILL.md`。需要交互或连续动画时读取 `../third-party/motion-design/SKILL.md`，记录主动作、次动作和环境动作，并检查实际时序。

三个上游 Skill 保留在项目内，来源版本见 `../third-party/sources.lock.json`。它们也通过 `.agents/skills` 的项目级入口提供给 Codex。按任务使用相关部分，原生能力与预算仍以 SDK 和下面的开发流程为准。

## 选择插件类型

使用统一插件 SDK。独立组件选择 `kind: "widget"`，性能仪表盘、Dock 项和灵动岛内容选择 `kind: "extension"`，容器皮肤选择 `kind: "theme"`。扩展和主题需要填写 `slot`，参照 `kong-plugin-sdk/README.md` 和 `schema/contract.json`。打包工具自动填写协议版本。主题只需 `manifest.json` 和 `theme.json`，权限为空，直接使用 `check` 和 `pack` 验证并打包。

## 原生组件开发流程

1. 运行 `node kong-plugin-sdk/cli.mjs capabilities` 和 `node kong-plugin-sdk/cli.mjs providers`。以当前实现和 `kong-plugin-sdk/src/index.d.ts` 为准。没有依赖时进入 `kong-plugin-sdk` 运行 `npm ci`。预览程序位置可通过 `KONG_WIDGET_BIN` 指定，构建步骤见 `kong-plugin-sdk/GUIDE.md`。
2. 新建用 `node kong-plugin-sdk/cli.mjs init ./my-card dev.local.card`。从包提取用 `node kong-plugin-sdk/cli.mjs edit ./card.kong ./new-directory`。已有工程直接编辑 `widget.tsx`。派生独立副本时换 ID，升级时增加版本号。
3. 保留 `export default widget({ size: [宽, 高] }, () => ...)` 结构。尺寸为 80–1024 的字面整数。在函数内读取 `kong.cpu.usage`、`kong.memory.usage`、`kong.gpu.usage`。用 `value === null` 区分缺样与真实零值。清单只申请使用的只读权限。不要编造本机没有的数据。
4. 单文件可定义多个函数组件，也可相对导入 src 下的 TS/TSX 模块，参考 gallery/src/scenes.ts。最多 16 个模块，每个 16 KiB，入口与模块合计 64 KiB。禁止外部依赖、动态导入和自定义构建钩子。布局用 panel、column、row。用 kong.viewport.width 和 height 根据 DIP 尺寸调整布局，在 requires 中声明 layout.viewport。文字用 text，可加 text-left、text-right、font-bold 或 truncate。用 `<text fit>` 自动测量标题，用 `<text wrap class="line-clamp-2">` 显示最多两行正文。多行不要加 truncate。等宽仪表用 `w-0 grow`，在 requires 中加入 layout.grow。排版练习见 `kong-plugin-sdk/examples/text-layout/widget.tsx`。常用 class 有 `p-4 gap-2 rounded-2xl bg-[#111B2C]`、`h-6 text-lg text-[#5FE1C0]`。ring 和 bar 需要唯一 id 和 0–100 或 null 的 value。各节点可用 onPress、onDoublePress、onMouseEnter、onMouseLeave，清单 requires 加入 input.node。仅根节点可用 animate.scale。保留可拖动的空白区域。不支持浏览器 DOM、任意 CSS、外部模块与网络。
   - 纵向列表参考 `kong-plugin-sdk/examples/scroll-list/widget.tsx`。用 useState 保存 scrollY，onWheel 的 deltaY 正值向下，按内容高度和可见高度限幅。固定标题和页脚用 shrink-0。静态裁剪用 overflow-hidden。用 onKeyDown 处理方向键、Home、End、PageUp、PageDown。可点击项默认支持 Tab、回车和空格。切换内容时绑定到稳定的父节点以保留焦点。
   - 层叠参考 `kong-plugin-sdk/examples/layered-card/widget.tsx`。stack 直接子项默认铺满容器，用 left、top、right、bottom 锚定。普通容器里的悬浮控件用 position="absolute"，同时给出锚点和宽高。zIndex 排序同级子树，数值相同保留源码顺序，点击优先命中上层有对应事件的节点。渐变用 bg-gradient-to-r、from-[#125A69]、可选 via-*、to-[#3A9D8A]，或显式 background 对象。只支持一层非重复线性渐变和 2–8 个升序色标，支持 alpha。渐变替代实色背景。径向及多层渐变仍不可用。用 capture 的同一点击坐标验证切换 zIndex 前后的选择结果，确认重叠是主动设计。
   - Grid 与图片参考 `kong-plugin-sdk/examples/gallery/widget.tsx`。columns/rows 支持 DIP 数值、auto 与正数 fr，最多 8 列，cell 起点从 1 开始。PNG 只放 assets，使用小写 ASCII 名称。最多 8 张，每张 256 KiB、1024×1024，合计 512 KiB，解码合计 4 百万像素。image 的 fit 为 cover、contain、stretch，可设置 opacity 与圆角，不使用网址或任意本机路径。
   - 自定义点云、立体网格与辉光先检查 `capabilities` 中的 `paint.gpuScene`。支持时可用 `init <project> <id> --template gpu-wave` 或 `gpu-noel`，参考 `GUIDE.md` 末尾的资源协议。使用项目内 `generate.mjs` 离线生成 `gpu.json`，只运行自己编写或已审核的生成器。通过 TSX 设置 uniforms、transitions 和输入，必须提供 assets 中的静态 PNG。用 `capture --transparent` 检查透明背景，用 `--press x,y --at 900` 和第二次 `--press x,y` 检查往返动画。GPU 组件只支持独立窗口，旧宿主可继续使用原有接口。
   - Canvas 参考 `kong-plugin-sdk/examples/trends/widget.tsx`。使用 `<canvas viewBox={[340,120]} draw={draw}/>`，通过 fillRect、fillCircle、路径、曲线、stroke/fill、变换和裁剪绘图。颜色用十六进制。优先让数据或状态变化触发绘制，需要连续动画时才填写 fps，范围为 1–144。超过 60 时须声明 `canvas.highRefresh`。0 表示关闭连续帧。`frame.time` 和 `frame.delta` 为秒，`kong.sampleTime` 为采样毫秒。历史放 useRef，用时间戳去重并限制长度，null 断线。隐藏自动暂停，逐帧 draw 在沙箱执行。GPU 绘制降低了宿主栅格化与呈现开销，但持续 Canvas 仍执行 JS 并提交绘制结果，应优先复用稳定场景、直接绑定和原生动画。viewBox 每边不超过 2048，单帧绘图 JSON 不超过 24 KB。
   - 悬浮球与根弹簧参考 `kong-plugin-sdk/examples/orb/widget.tsx`。材质在 widget 配置里用字面量 `{type:"glass",fallback:"#142832ee"}` 声明。无玻璃环境和 PNG 捕获使用 fallback，type none 始终使用 fallback。玻璃效果需看真实窗口。
5. 对自己创建或已审阅的源码执行 `node kong-plugin-sdk/cli.mjs check ./my-card --json`。看 ops 和 reads，检查缺样、更新、悬停、离开和双击后的行为。check 直接调用脚本宿主。陌生代码先审阅，原生预览使用 AppContainer。
6. 执行 `node kong-plugin-sdk/cli.mjs capture ./my-card --out ./card.png`，实际查看截图并修复文字截断、间距和对比度问题。截图使用模拟数据。用 `check ./my-card --layout --size 180x120 --dpi 144 --json` 检查窄窗口，查看 layout.warnings 和 labels 中的 trimmed。重要文字优先缩短或换布局。可添加 `--press 75,118` 模拟点击，按布局换成对应的 DIP 坐标，比较目标与相邻区域。用 `--wheel 80,72,40` 和 `--keys Tab,End,Tab,Enter` 回放列表操作，按滚轮、按键、点击顺序执行。检查裁剪边界、焦点和选择结果。需要交互时执行 `node kong-plugin-sdk/cli.mjs preview ./my-card`，此命令会等到窗口关闭。
7. 执行 `node kong-plugin-sdk/cli.mjs test ./my-card --matrix --out ./evidence` 检查最小尺寸、明暗背景、96/144/192 DPI 和撤权场景。用 `--samples` 回放采样 JSON，`--at` 毫秒固定时间，`--baseline` 对比已有矩阵。开发时可用 dev，只更新自己的预览，失败保留上一版。需要性能基线时用 `profile`，并注意它运行 SDK 的 Direct2D 软件基准，不代表 Shell 的自动 GPU 合成路径，也不测 GPU 使用率。检查桌面实机性能时，通过「插件中心 → 运行诊断」确认实际路径，再结合脚本请求数、IPC 字节和缓存计数分析瓶颈。需要软件与 GPU 对照时，在相同构建、组件、尺寸和负载下，分别使用默认 `auto` 和 `KONG_WIDGET_PRESENTER=software`，将结果标明为宿主 CPU 与提交观测，不解释为 GPU 执行时间。
8. 执行 `node kong-plugin-sdk/cli.mjs pack ./my-card --out ./card.kong`。交付源码、截图和包，区分预览输入与实机数据。安装或更改用户已有实例时按用户授权操作，保留可回滚的旧版本。二次创作用 `remix ./original.kong ./my-copy --id dev.local.copy`，检查原许可，保留 LICENSE 和 source-info。新包自动包含逐文件摘要，不能据此验证发布者身份。

清单的可选 `requires` 只填写 `capabilities` 列出的必需功能，删除未使用的模板能力。用 `kong.cpu.status === "denied"` 区分用户关闭权限和暂时没有采样。运行 `node kong-plugin-sdk/cli.mjs capture ./my-card --deny cpu --out ./denied.png` 检查关闭后的界面，确保其他读数仍然正常。模拟权限不会修改个人配置。

使用 MCP 时运行 `node kong-plugin-sdk/mcp.mjs --workspace <已有目录>`，工具复用同一 CLI，读写局限在该目录的组件源码和 PNG。默认不开放安装与回滚，需显式 --profile 才启用。不要修改个人 AI 工具配置，除非用户授权。可用工具和精确预算见 `kong-plugin-sdk/GUIDE.md`。


## SDK 2.8

请参考 SDK 的 `GUIDE.md` 创建组件。`--json` 使用 `result` 和 `error`，dev 输出逐行事件。用 `permissions` 检查新增权限，预览操作不会真实切换播放。持续状态显式声明版本，直接绑定仅用 cpu、memory、gpu。查看 `schema/contract.json` 确认插槽和动作。主题与实例开发需要明确目标 profile，默认使用独立预览。
