# 集成的视觉与动画 Skills

`kong-widget` 经由 [kong-design-router](../kong-design-router/SKILL.md) 按需选读。仓库中可运行 `node kong-plugin-sdk/cli.mjs skills "像素风"`。目录只保留一个同名技能入口，避免检索时返回重复功能。

## GitHub 原文和分发范围

`design.lock.json` 记录 GitHub 仓库、提交、技能路径和每份 `SKILL.md` 的 SHA-256。用 `https://github.com/{repository}/blob/{revision}/{path}` 核对原件。有 `archive` 时先打开提交里的该压缩包，再查找内部 `path`。分类、检索规则和路由由 Kong 提供。保留上游文件的原始措辞、元数据和格式。

| distribution | 位置和用途 |
| --- | --- |
| `design` | `design/{repository}/{path}`。随 SDK 打包，沿用各自的许可证和署名要求。 |
| `existing` 或带 `existing` 的条目 | 保留原目录，文件位置为 `existing` 字段。 |
| `local` | `local/{repository}/{path}`。未确认分发条件、附带限制或需单独处理许可的项目仅留本机，Git 和发布包排除此目录。 |
| `reference` | 资料目录或不含对应设计技能的仓库，仅记录来源。 |

为控制 SDK 体积，目录保留 `SKILL.md`、许可证、README、锁定索引、小型脚本和配置文件。大型图片、音视频、字体、演示素材和生成索引不随技能分发。技能入口和 SDK 检索不依赖这些可选素材。

通用合集只选设计相关技能，排除测试夹具和重复客户端镜像。引入的是原始技能入口与选用的配套目录。部分仓库的演示站、示例、影音素材、符号链接和外部运行环境未内置。外部工具、服务、素材授权和商业使用条件需按各上游说明确认。SDK 不会自动执行脚本或注册钩子。手绘风格库来自 [yang0 / handraw-style](https://github.com/yang0/handraw-style)。

## 原有三个入口

- `create-game-assets` 来自 `Skyrant/gamedev-agent-skills`。它用于建立美术方向、资产清单、技术帧、来源记录和原生尺寸验收。
- `motion-design` 来自 `LottieFiles/motion-design-skill`。它用于确定情绪、主次环境动画、时长、缓动、预备动作和跟随动作。
- `canvas-design` 来自 `anthropics/skills`。它用于建立视觉哲学、空间构图、色彩关系和克制的文字层级。

## Kongdesktop 使用约定

`kong-widget` 负责组件 API、原生 Canvas 预算、交互和打包。需要场景资产和连续动画时可按以下流程整理设计。

1. 先写 `art-direction.md`，锁定形状语言、颜色角色、材质和画面层次。
2. 再写 `asset-manifest.json`，记录每个视觉层的职责、尺寸和来源。
3. 用 `animation-plan.md` 记录主动作、次动作和环境动作的时序。
4. 运行原生截图、窄窗口截图和交互测试。画面在实际 DIP 尺寸可读后才算通过。

## 项目级发现

仓库的 `.agents/skills` 提供上述三个同名入口和 `kong-design-router`。无需全局安装或改动个人配置。

`sources.lock.json` 固定了每个仓库的提交与许可。上游 Skill、参考资料、字体和辅助脚本保持原样。入口包装文件和本说明属于项目集成内容。辅助脚本只在需要时运行，下载 Skill 不会自动执行其中的脚本。
