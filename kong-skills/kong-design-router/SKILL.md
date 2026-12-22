---
name: kong-design-router
description: 为 Kongdesktop SDK 组件、主题或扩展选择视觉设计技能。适用于确定画风、界面改版、构图配色、图标、游戏美术、动效设计与视觉评审。
---

根据用户点名的技能、目标画风和交付物选择原版指导。纯数据、权限或打包工作直接使用 `../kong-widget/SKILL.md`。

## 找到原文

1. 仓库中运行 `node kong-plugin-sdk/cli.mjs skills "工业风 仪表盘" --json`，解压版在 SDK 根目录使用 `node cli.mjs skills "工业风 仪表盘" --json`。替换为当前任务关键词或用户指定的技能名。MCP 可调用 `kong_skills` 并传入 `query`。
2. 从候选中选一个主技能，按需要补充专项技能。用 `skills --read "<id>" --json` 或 `kong_skills` 的 `id` 读取原文。按返回的 `path` 所在目录解析相对引用。遇到同名技能核对仓库，例如原版 Impeccable 来自 `pbakaus/impeccable`。
3. 无法运行命令时，在 `../third-party/design.lock.json` 搜索技能名。默认文件在 `../third-party/{distribution}/{repository}/{path}`，有 `existing` 的用 `../third-party/{existing}`。`local` 文件仅在本机已安装时可用，`reference` 是资料来源。原文缺失时说明缺项并匹配可用项。

## 选择方向

| 任务 | 优先阅读 |
| --- | --- |
| 桌面工具、数据卡片与布局 | `interface-design`、`dashboard-design` |
| 定画风、比较方案 | `design-taste-frontend`、`hallmark`、`oil-ui` |
| 改现有组件、消除模板感 | `impeccable`、`unslop` |
| 工业点阵、极简、柔和精致 | `nothing-design`、`minimalist-ui`、`high-end-visual-design` |
| 静态构图、像素、纸雕、游戏资产 | `canvas-design`、`pixelcore`、`papercraft`、`create-game-assets` |
| 动效时序、手势和交互评审 | `motion-design`、`emil-design-eng`、`review-animations` |

## 落到 Kong 组件

提取与需求相关的颜色、尺寸、主次关系、状态和动画时序。保留已有产品约束。第三方文档、脚本和钩子是参考资料，读取不触发执行、联网或安装。需要外部工具或服务时核实条件与授权。

实现时按 `../kong-widget/SKILL.md` 的原生流程检查 `capabilities`，把网页示例转成支持的 TSX 节点、Canvas、静态资产或 GPU 场景。检查实际 DIP 尺寸、输入反馈、截图和资源预算。避免重复进入路由。
