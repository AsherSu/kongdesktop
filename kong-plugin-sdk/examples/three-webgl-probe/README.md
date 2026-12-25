# 潮汐棱镜 · Three.js

这是一个 560 × 448 的独立桌面组件。Three.js 0.128.0、本地场景页和静态占位图都封装在同一个 `.kong` 文件中。页面通过 WebView2 创建 WebGL 上下文，绘制多面体、轨道和底座，默认以 30 FPS 为目标。无需启动 HTTP 服务。

在仓库根目录使用配套 Debug 构建运行以下命令。

```powershell
$env:KONG_WIDGET_BIN = (Resolve-Path native-rebuild/cmake-build-debug).Path
$project = 'kong-plugin-sdk/examples/three-webgl-probe'
$pack = 'build-artifacts/three-webgl-component/tidal-prism.kong'
node kong-plugin-sdk/cli.mjs pack $project $pack
& "$env:KONG_WIDGET_BIN/KongPluginPreview.exe" $pack --verify-web
& "$env:KONG_WIDGET_BIN/KongPluginPreview.exe" $pack
```

`--verify-web` 等待页面的首帧通知和合成层挂载，成功时输出 `web-scene-ready`。交互预览和桌面组件右上角会显示“WebGL 渲染中”。单击模型暂停或继续动画。拖动模型旋转，滚轮缩放，右上角显示缩放比例。要移动未锁定的桌面组件，直接拖动顶部标题区，或按住 Shift 拖动模型。使用 `--pet` 可试用无边框桌面窗口，按 Esc 退出。离线截图、加载过程中或运行失败时显示 `assets/still.png`。

修改 `widget.tsx` 的 `uniforms.speed` 可以调整核心转速。替换模型时保留 `web/index.html` 中的首帧和错误通知，并将依赖文件放入 `web/`。Three.js 的 MIT 许可位于根目录 `LICENSE`，打包时会合并进组件许可。

在安装了 WebView2 的 Windows 桌面上可运行以下集成测试。测试同时覆盖真实示例、资源校验失败、缺失摘要、静态回退和页面报告渲染失败。

```powershell
$env:KONG_WIDGET_WEB_TEST = '1'
node --test kong-plugin-sdk/src/web-assets.test.mjs
```
