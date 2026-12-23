# 游戏循环、输入与存档

[返回总体设计](../desktop-games.md) · [场景](scene.md) · [桌面](desktop.md) · [验证](delivery.md)

下文为拟议契约。当前 `frame` 只驱动 Canvas，现有管道里的裸字符串 `tick` 仅采样保留场景。新增 `gameStep` 走独立请求，防止旧脚本因开启动画被重复执行。

## 1. 开发接口

```tsx
import { widget, useRef, useGameLoop, useKeyboard, usePointer,
         usePersistentState } from "@kong/widget"

export default widget({
  size: [480, 320],
  state: { version: 1 },
  game: { hz: 60, mode: "focused", space: "local" },
  material: { type: "none", fallback: "#00000000" }
}, () => {
  const x = useRef(240)
  const [best, saveBest] = usePersistentState("best", 0)
  const keys = useKeyboard(["KeyA", "KeyD", "ArrowLeft", "ArrowRight"])
  const mouse = usePointer("arena", { capture: "drag" })
  useGameLoop(({ dt }) => {
    const right = keys.down("KeyD") || keys.down("ArrowRight")
    const left = keys.down("KeyA") || keys.down("ArrowLeft")
    const goal = mouse.down(0) ? mouse.x : x.current + (Number(right) - Number(left)) * 180 * dt
    x.current = Math.max(12, Math.min(468, goal))
    if (mouse.released(0) && x.current > best) saveBest(Math.floor(x.current))
  })
  return <canvas gameTarget="arena" viewBox={[480,320]} fps={60}
    draw={ctx => ctx.fillCircle(x.current, 160, 12, "#44CCFF")} />
})
```

这个最小示例用方向键或左键拖动圆球，松开鼠标才更新最远位置。正式模板还应包含开始、暂停、重玩和键盘焦点指示。`game` 配置由编译器提取到固定结构的 `gameConfig`，与代码一起做完整性校验。运行期只能在声明的目标内操作。

| 拟议接口 | 语义与约束 |
| --- | --- |
| `useGameLoop(fn)` | 每实例仅一个。回调收到 `step`、秒制 `dt`、`elapsed`、固定种子的 `random()`、上一物理步接触、动作完成事件和命令写入器。禁止返回 Promise |
| `useKeyboard(codes)` | 只暴露声明键的 `down/pressed/released` 和有序 `edges`。使用位置键码，支持字母、数字、方向、空格和 Shift。无文本、剪贴板或系统组合键 |
| `usePointer(target, options)` | 读目标局部 `x/y/dx/dy`、`inside`、左中右键边沿、滚轮 DIP、捕获和取消状态。坐标经 DPI、祖先逆变换、裁剪和 `viewBox` 变换，捕获后允许越界 |
| `useGameControl()` | 读取生命周期及原因，申请 `pause/resume/restart`。用户暂停、隐藏、权限撤销的优先级高于脚本请求 |
| `useScene(id)`、`usePhysics(id)` | 稳定句柄，只能引用本实例登记的实体。查询只读已提交状态，命令在本步末校验，不能直接操作窗口 |
| `useRef/useState/usePersistentState` | 高频内部数据用引用，UI 变化用状态，进度持久化保持原接口。禁止在绘制回调写进度或发起宿主动作 |

所有 hook 在组件顶层注册，挂载后通过稳定句柄读取本步快照。`draw()` 可多次执行或跳过，不能改变游戏规则。一次步进内的 UI 更新合并提交。纯 `useRef` 改变不触发整棵 TSX 重建，Canvas 按其自身时钟读取。

在 [index.js](../../../kong-plugin-sdk/src/index.js) 的 `prepare/finish` 周期登记和注销 hook。收到 `gameStep` 时依次切换输入快照、派发上一步的拾取与接触、调用一次最新的逻辑回调、刷新组件并导出命令。输入处理器可提交控制命令，暂停时仅允许继续、重开、退出等管理操作。没有游戏循环的模型展示器继续由原生事件唤醒，拾取或旋转不需要常驻脚本定时器。

## 2. 调度与时序

宿主为每个实例维护 `epoch, step, hz, accumulator, seed, pausedReasons`。`hz` 取 15、30 或 60，默认 30。使用单调时钟和整数累积量 `elapsedNanoseconds × hz`，每满十亿执行一步。`dt = 1 / hz`，虚拟时钟复用同一算法。显示器刷新率只影响展示。

```mermaid
sequenceDiagram
    participant W as 窗口线程
    participant H as 实例工作线程
    participant Q as QuickJS
    participant R as Rust 校验与物理
    participant G as GPU 服务
    W->>H: 追加带时间和序号的输入
    H->>Q: gameStep N 和 N-1 的接触
    Q-->>H: 命令、UI 增量、待存档变更
    H->>R: 校验整批并推进 N
    R-->>H: 快照 N 与接触 N
    H->>G: 发布最近两个已提交快照
    G-->>W: 已接受帧号、姿态与命中掩码
```

- 在 [WidgetHost](../../../native-rebuild/apps/shell/plugins/widget_host.cpp) 的等待条件加入 `nextGame`。取动画、Canvas、游戏和输入的最近期限。`bindingOnly/nativeOnly` 快速路径在注册脚本游戏时不得吞掉 `gameStep`。同时到期时先逻辑、后绘制，Canvas 的 `frame` 不额外推进模拟。
- 一次唤醒最多追赶 3 步，每步等待上一条回复，每实例仅 1 个在途请求。超出部分丢弃整步积压并统计 `droppedTime`，保留余数。时间跳变超过 250 ms 进入时钟重置，清输入，不补发几秒前的击键。回放按记录的步号运行，不受机器快慢影响。
- 原生模拟只读取通过校验的命令。动态物理体以解算结果为准，手动控制的运动学物体以目标为准。GPU 读取两份不可变的模拟快照，用余数插值位置和旋转。传送、重开和跨拓扑恢复时取消插值。
- `focused` 模式首次点击开始，失焦暂停，用户点继续后恢复。`ambient` 模式支持桌宠无焦点巡逻，失焦立即撤销按键和拖拽，后台默认 15 Hz 展示，纯待机可只在原生播放动作。隐藏、锁屏、系统休眠和用户暂停均停止逻辑与 GPU 连续提交。恢复时重设时基，只有所有暂停原因清除才运行。
- `restart` 增加 `epoch`，重建本局引用、随机种子、输入及物理世界，保留已保存进度。关闭先撤销捕获和工作队列，随后释放视图、物理与资源引用。旧代回包直接丢弃。

## 3. 输入仲裁

普通组件继续走 `Navigate` 和 `Pointer`。游戏激活后由窗口处理 `WM_KEYDOWN/UP`、鼠标移动、按下、释放、滚轮、捕获变更、失焦和取消。只处理具有焦点的本实例，避免任何全局按键监听。`Esc` 始终交还宿主暂停或退出，系统快捷键、输入法组合和插件管理菜单优先。Tab 在非游戏状态保持原有焦点顺序。

| 指针落点 | 按下 | 移动与释放 |
| --- | --- | --- |
| 宿主菜单、关闭、编辑边框 | 宿主独占 | 沿用原行为 |
| 上层分数面板的按钮 | 命中最上方可交互 UI | 完成一次 UI 事件，阻止穿到游戏 |
| `gameTarget` 或可挑选模型 | 锁定目标、帧号和本次指针序号 | 拖拽只更新游戏。移动超过 4 DIP 取消单击。释放或取消时清捕获 |
| 显式拖动柄、编辑模式 | 未锁定时交给 `BeginMove` | 只移动组件，游戏收到 `cancel` |
| 掩码外空白 | 由系统交给下层窗口 | 不模拟、转发或重放点击 |

按下后由宿主立即决定是否 `SetCapture`，避免等脚本回复时丢失释放。捕获目标销毁、切屏、失焦、`WM_CANCELMODE`、`WM_CAPTURECHANGED` 都生成一次 `cancel`，清空 held 集合。`cancel` 不算 `released`，不发奖励。右键默认开管理菜单，选择游戏占用右键时保留 Shift+右键与托盘入口。无游戏声明时旧粒子旋转捷径和窗口拖动保持原优先级。

输入按 `(timestamp, seq)` 分配给首个覆盖它的逻辑步。连续移动合并为最新位置及累计位移，滚轮累加，按键自动重复只保留按住状态。两步间同一键按下又松开，两个边沿都保留。单实例环形队列拟定 256 条，每步至多 64 条离散事件。发生溢出先舍弃移动，仍不足时发清空标记、撤销捕获并暂停，不能留下永久按住的键。

## 4. 传输与提交

以下 JSON 展示拟议的字段，省略已有的样本、许可和 viewport。真实消息沿用私有管道。`gameStep` 只在协商 `game.loop` 后有效。

```json
{
  "event": "gameStep",
  "game": {
    "epoch": 3, "step": 81, "hz": 60, "presented": 104,
    "held": ["KeyD"],
    "edges": [{"seq": 19, "kind": "down", "code": "KeyD"}],
    "pointer": {"target": "arena", "x": 225, "y": 110, "buttons": 0},
    "contacts": [{"a": 7, "b": 9, "phase": "begin"}]
  }
}
```

```json
{
  "game": {
    "epoch": 3, "step": 81,
    "commands": [["velocity", 7, 120, 0], ["play", 7, "walk", 120]]
  }
}
```

`velocity` 以所属世界的单位每秒计，`play` 最后一项为混合毫秒。回复中的 `game` 是原场景提交的可选区段。保留现有 35,000 字节展开上限，游戏区段初始分配 12 KiB，最多 128 条命令。入站游戏数据拟限 16 KiB，整体仍受现有输入行上限控制。大量粒子运动、骨骼和碰撞体驻留原生层。触发超限要报告具体字段和用量，不能截断命令后继续提交。

在 [main.rs](../../../kong-render/src/main.rs) 扩展输入类型和事件白名单，在 [bridge.js](../../../kong-plugin-sdk/src/bridge.js) 处理 hook 和步进，在 [retained.rs](../../../kong-render/src/retained.rs) 校验枚举、有限值、实体代次、命令顺序、作用域和限额。新增 `kong_scene_frame_v2` 和带 `size/version` 的可选输出结构，旧 FFI 保留。宿主取出前复制有效载荷，禁止跨帧悬挂引用。

新增游戏提交先暂存，再对照宿主实体表和授权二次检查。失败时保留上一份有效场景、停止故障脚本并提供重启。QuickJS 堆内变化没有事务回滚能力，禁止让失配的脚本继续运行。KGP1 重发只恢复提交字节，以 `(instance, epoch, step)` 去重，不能二次结算或重复施加冲量。

## 5. 存档与恢复

- 沿用 [storage.js](../../../kong-plugin-sdk/src/storage.js) 的 8 KiB、深度 8、显式迁移和 [WidgetStateStore](../../../native-rebuild/apps/shell/plugins/widget_state.h) 的每实例两版本快照。保存 `schemaVersion` 对应的进度、最高分、外观、随机种子及最近结算编号。模型和逐帧位姿不进存档。
- 普通进度合并写入，拟议最长脏周期 5 秒。结算、购买、暂停和正常退出触发立即提交。以 `roundId` 去重，在同一版本快照同时写入奖励和结算编号。原子替换成功才显示“已保存”，失败保留旧文件和待重试状态。预览仅使用内存存档。
- 现有权限掩码变化会重置对应旧状态。新增桌面权限使用独立授权记录，撤权立即清除环境快照和相关缓存，保留与这些权限无关的局内进度。旧权限的重置策略保持不变。回退旧版本读取对应快照，迁移失败提供恢复入口，禁止覆盖原档。
- 回放记录模板版本、包摘要、运行时构建、固定种子、初始存档副本、逐步输入、拓扑夹具和预期断言。可重复性以同一构建、相同平台及固定步为边界。比较离散状态和容差内的物理值，跨 GPU 图像使用容差比较。
