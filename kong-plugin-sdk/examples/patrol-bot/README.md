# NORI 桌面巡游机器人

双击 `Start-Nori.cmd` 以透明桌宠模式运行，或双击 `Preview.cmd` 在普通窗口中预览。Windows x64 版不需要安装 Node.js。桌宠预览可通过右键菜单关闭，也可以在停止巡游后聚焦机器人，按 Esc 退出。

- 点头部挥手，点身体转身。指针放在身体上滚轮缩放。桌宠模式按住 Shift 拖动可移动位置。
- 点击机器人获得焦点，按 F8 沿工作区底边巡游。再次按 F8、按 Esc 或点击机器人即可归位。巡游会退出当前小游戏。
- 「接金币」每局 20 秒。用 A、D 或左右方向键移动，也可以按住游戏区域拖动。P 暂停或继续，R 重开。切到其他应用后会暂停。完成一局才结算，3 枚金币解锁第二套涂装。
- 独立预览的金币和选项仅在本次进程内有效。在支持新能力的 Kongdesktop 中导入 `desktop-patrol-robot.kong` 并添加到桌面后，金币、最高分、涂装和开关由宿主按实例保存。旧版宿主可能拒绝这个包。

## 自定义

在新版 SDK 目录下运行以下命令。新建模板已经包含机器人。导入自己的模型会替换目标项目的 `gpu.json`、`assets/robot.png` 和 `model-info.json`，保留 TSX 和组件标识。

```powershell
node cli.mjs init my-pet dev.example.my-pet --template game-pet
node cli.mjs import-model my-pet model.glb
node cli.mjs check my-pet --layout --dpi 144
node cli.mjs pack my-pet my-pet.kong
```

模型导入支持 OBJ、未压缩 GLB、数据内嵌的 glTF，FBX 为实验性。转换器将静态几何和基础色烘焙成顶点数据，按包内 4 MiB 顶点预算限制大小。不保留纹理、骨骼、表情和原文件动作。头部热区、挥手关节和换色区域针对 NORI 编写，换模型时应同步调整。用 `node tools/build-patrol-robot.mjs my-pet` 可重新生成 NORI 的资源。

使用默认 480 × 360 布局和 GPU 模式。软件渲染仅提供静态模型图，无法同步显示模型位移，小游戏应使用 GPU。漫游按显示器工作区和水平相邻屏幕处理，不读取图标位置。当前没有图标避障或跨屏插值。
