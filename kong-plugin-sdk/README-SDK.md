# Kongdesktop Widget SDK 1.0.0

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

你可以让编程助手阅读 `kong-skills/kong-widget/SKILL.md` 并修改 `widget.tsx`。压缩包包含完整的 `kong-skills/` 目录，其中的 `third-party/` 保留设计 Skill、参考资料、字体、辅助脚本和许可证。原有的 `kong-widget/SKILL.md` 入口也继续保留。修改后重新运行检查和打包命令，再将生成的 `.kong` 导入 Kongdesktop 的插件中心。

运行 `node "$sdk\cli.mjs" preview .\my-widget` 可打开交互预览窗口。如需使用其他版本，请将 `KONG_WIDGET_BIN` 指向包含这三个程序的目录。

## 性能测试

用随包提供的 CPU 绑定示例测试静态、数据更新、动画和隐藏四种模式。空白模板没有订阅数据，基准程序在等待更新帧时可能超时。

```powershell
node "$sdk\cli.mjs" profile "$sdk\examples\binding" --out .\profile.json
```
