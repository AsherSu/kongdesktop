# Kongdesktop 统一插件 SDK 1.0.0

适用于 Windows x64 和 Node.js 22.13+。解压后，`cli.mjs` 会自动使用同目录的四个工具。

| 工具 | 用途 |
| --- | --- |
| `KongPluginHost.exe` | 运行插件，供 `check`、`inspect` 等命令调用 |
| `KongGpuCompiler.exe` | 在短生命周期进程中编译经校验的 GPU 材质图 |
| `KongPluginPreview.exe` | 原生预览、截图和布局检查 |
| `KongPluginBenchmark.exe` | 通过 `profile` 测量插件性能 |

在压缩包所在目录打开 PowerShell，执行以下命令。

```powershell
Expand-Archive KongdesktopWidgetSDK-1.0.0.zip -DestinationPath .
$sdk = (Resolve-Path .\KongdesktopWidgetSDK-1.0.0).Path
npm ci --prefix $sdk
node "$sdk\cli.mjs" init .\my-widget dev.local.my-widget --template blank
node "$sdk\cli.mjs" check .\my-widget --layout
node "$sdk\cli.mjs" capture .\my-widget --out .\preview.png
node "$sdk\cli.mjs" pack .\my-widget --out .\my-widget.kong
```

让编程助手阅读 `kong-skills/kong-widget/SKILL.md` 并修改 `widget.tsx`。原有的 `kong-widget/SKILL.md` 兼容入口继续保留。修改后重新检查和打包，再将 `.kong` 导入 Kongdesktop 的插件中心。

### 查找设计技能

视觉设计入口为 [kong-design-router](kong-skills/kong-design-router/SKILL.md)。可以按画风、交互或技能名查找，再用返回的 `id` 读取原文。

```powershell
$matchesFound = (node "$sdk\cli.mjs" skills "工业风 仪表盘" --json | ConvertFrom-Json).result
$matchesFound | Select-Object name, repository, id
node "$sdk\cli.mjs" skills --read $matchesFound[0].id --json
```

`skills` 不带查询时列出全部可用条目。MCP 工具 `kong_skills` 接受 `query` 或 `id`。加载原文会核对 SHA-256，不执行上游脚本。原始仓库、提交和相对路径见 `kong-skills/third-party/design.lock.json`。压缩包排除 `third-party/local/`，部分工具和素材需另外准备，详见 [来源说明](kong-skills/third-party/README.md)。

运行 `node "$sdk\cli.mjs" preview .\my-widget` 可打开交互预览窗口。如需使用其他版本，请将 `KONG_WIDGET_BIN` 指向包含这四个程序的目录。

## 性能测试

用随包提供的 CPU 绑定示例测试静态、数据更新、动画和隐藏四种模式。空白模板没有订阅数据，基准程序在等待更新帧时可能超时。

```powershell
node "$sdk\cli.mjs" profile "$sdk\examples\binding" --out .\profile.json
```
