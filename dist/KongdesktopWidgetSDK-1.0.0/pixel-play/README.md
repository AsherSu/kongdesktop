# 像素树 · Pixel Play

在 Kongdesktop 插件中心导入 `PixelPlay.kong`。无需数据权限。默认尺寸 768 × 468，天气初始关闭。点击任一植物或右上角“摇一摇”，计数从 88,633 起按实例保存。长按树冠让枝叶弯曲，松手回弹。背景空白处可以拖动组件。

- 点击微风或暴风可分别设置风速与阵风为 40 / 45 和 100 / 85。方向按钮切换左右风，右侧开关显示蓝色骨架。
- 点击滑条上的位置可设置 0、20、40、60、80 或 100，滚轮可按 5 微调。键盘 Tab 聚焦后可用方向键微调。改变风速会开启天气。
- 宽度低于 310 或高度低于 227 时只展示可交互植物。高度低于 355 时隐藏计数和滑条。
- 原生版以分层像素图和关键帧驱动树冠，用 Canvas 绘制落叶、骨架与风向袋。SDK 1.0.0 不提供连续指针坐标和 Web Audio，原生版不含跟手拖动或声音。

## 单文件网页

直接打开 `index.html`，无需联网。点击植物、按数字键 1 到 3 或拖动枝条。拖动不增加摇动次数。网页使用逐像素骨骼绑定、角弹簧和可选的合成风声与摇树声。左上角回转箭头恢复初始风场，下载按钮保存当前透明背景的像素画。网页计数使用浏览器本地存储，和桌面组件分开。

## 本地构建

从本 SDK 根目录运行以下命令。离线脚本使用 Node.js 22.22 内置模块和本目录自带的 Weaver、KongPluginHost、KongPluginPreview，无需安装 npm 依赖。

```powershell
node pixel-play/build.mjs --test
node pixel-play/test.mjs
```

`widget.tsx` 和 `manifest.json` 是原生入口和清单。`art.mjs` 程序化生成七个原生图层，也会内嵌进 `page.html` 模板输出独立的 `index.html`。修改美术或模板后请重新生成。`build.mjs` 只适用于此项目的 JSX 写法，使用 SDK 的摘要函数并调用原生预检。它不执行 TypeScript 静态类型检查。

`preview.png`、`storm.png`、`shake.png`、`dark.png`、`bones.png`、`meter.png` 和 `narrow.png` 为 SDK 原生截图。`checks` 下为不同尺寸、DPI、背景色的检查结果。`test.mjs` 使用模拟输入与绘图接口回放交互，不启动浏览器或播放声音。
