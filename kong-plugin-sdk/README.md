# Kongdesktop 统一插件 SDK

同一套开发工具支持独立桌面组件、容器扩展和主题。项目通过 `manifest.json` 的 `kind` 选择用途。`slot` 指定扩展或主题的挂载位置。打包器自动填写宿主协议字段，创建项目时无需选择 API 版本。

| 用途 | kind | 入口 | slot |
| --- | --- | --- | --- |
| 独立桌面组件 | `widget` | `widget.tsx` | 省略 |
| 性能仪表盘 | `extension` | `widget.tsx` | `performance.content@1` |
| Dock 项 | `extension` | `widget.tsx` | `dock.item@1` |
| 灵动岛内容 | `extension` | `widget.tsx` | `island.expanded@1`、`island.compact@1` 或 `island.notification@1` |
| Dock 和灵动岛皮肤 | `theme` | `theme.json` | `dock.theme@1` 或 `island.theme@1` |

## 从空白组件开始

在解压后的 SDK 目录运行以下命令。开发环境需要 Windows x64 和 Node.js 22.13 或更高版本。

```powershell
npm ci
node cli.mjs init ./my-widget dev.local.card
node cli.mjs check ./my-widget --layout
node cli.mjs capture ./my-widget --out ./card.png
node cli.mjs pack ./my-widget --out ./card.kong
```

默认项目没有数据权限。要创建可交互的 CPU、内存和 GPU 监控组件，使用 `node cli.mjs init ./my-pulse dev.local.pulse --template pulse`。需要扩展已有性能窗口时，参考 [性能扩展示例](examples/extension/manifest.json)。内置仪表盘使用保留标识 `kong.performance`，第三方项目请使用自己的 ID。

## 制作 Dock 主题

在单独的目录中创建 `manifest.json` 和 `theme.json`。主题不执行脚本，也不申请数据权限。

```json
{
  "id": "dev.local.lagoon",
  "name": "浅湾",
  "version": "1.0.0",
  "kind": "theme",
  "slot": "dock.theme@1",
  "entry": "theme.json",
  "permissions": []
}
```

```json
{"background":"#152337","accent":"#65E6CE","opacity":85,"radius":24}
```

## 制作灵动岛主题

灵动岛主题可配置外壳颜色、透明度、形态、转场速度、展开曲线和弹簧回弹强度。形态支持 `capsule`、`rounded`、`square` 和 `attached`。动画支持 `spring`、`smooth` 和 `snappy`。安装或移除主题会通过宿主的岛屿动画应用或还原这些设置。

```json
{
  "background":"#101820",
  "accent":"#66F0D0",
  "opacity":90,
  "speed":"normal",
  "shape":"rounded",
  "bounce":"bouncy",
  "motion":"snappy"
}
```

内容插件使用 `island.compact@1` 或 `island.expanded@1` 插槽。灵动岛可同时显示多个展开插件卡片，宿主负责尺寸、排列、生命周期和输入转发。参见 [灵动岛专注卡样例](../plugins/island-focus-card)。

运行 `node cli.mjs pack ./lagoon --out ./lagoon.kong`，将生成的 `.kong` 文件导入插件中心。每个插槽允许的事件、数据权限和主题参数由宿主校验。`@1` 是插槽标识的一部分。

[快速开始](README-SDK.md) · [开发指南](GUIDE.md) · [类型声明](src/index.d.ts) · [字段与权限](schema/fields.md) · [插槽与能力](schema/contract.json)
