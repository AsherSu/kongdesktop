# 集成的视觉与动画 Skills

这些 Skill 作为项目内的设计参考，供 `kong-widget` 组件开发使用。

## 来源

- `create-game-assets` 来自 `Skyrant/gamedev-agent-skills`。它用于建立美术方向、资产清单、技术帧、来源记录和原生尺寸验收。
- `motion-design` 来自 `LottieFiles/motion-design-skill`。它用于确定情绪、主次环境动画、时长、缓动、预备动作和跟随动作。
- `canvas-design` 来自 `anthropics/skills`。它用于建立视觉哲学、空间构图、色彩关系和克制的文字层级。

## Kongdesktop 使用约定

`kong-widget` 仍然负责组件 API、原生 Canvas 预算、交互和打包。三个 Skill 负责设计决策。

1. 先写 `art-direction.md`，锁定形状语言、颜色角色、材质和画面层次。
2. 再写 `asset-manifest.json`，记录每个视觉层的职责、尺寸和来源。
3. 用 `animation-plan.md` 记录主动作、次动作和环境动作的时序。
4. 运行原生截图、窄窗口截图和交互测试。画面在实际 DIP 尺寸可读后才算通过。

## 项目级发现

仓库的 `.agents/skills` 包含三个同名入口，指向这里保留的完整上游内容。无需全局安装或改动个人 Codex 配置。项目入口将在后续对话中由支持项目技能发现的客户端加载。本次任务已经直接读取并应用原文。

`sources.lock.json` 固定了每个仓库的提交与许可。上游 Skill、参考资料、字体和辅助脚本保持原样。入口包装文件和本说明属于项目集成内容。辅助脚本只在需要时运行，下载 Skill 不会自动执行其中的脚本。
