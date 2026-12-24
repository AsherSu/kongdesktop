# 灵动圆岛扩展插件设计

本文保留完整扩展方向。当前已实现 `island.circle@1` 原生摘要协议、独立详情渲染、悬停提示、键盘与滚轮转发、溢出列表和最多 7 个实例的容量管理。SDK 的 `circle()` 为摘要和详情分别追踪依赖，收起时不挂载详情视图。新增 `kong.app` 只读状态字段和按插件实例路径绑定的可见窗口监控。

## 1. 使用体验

圆岛是主岛右侧独立的小圆入口。用户在插件中心添加「应用直看」，选择 VS Code，右侧就出现应用图标。打开两个编辑器窗口时角标显示 2。鼠标移到圆岛上显示「VS Code · 2 个窗口 · 当前在前台」，点击后主岛直接展开该实例的详情。回到收起态时，圆岛回到原位。用户可再添加一次同一插件，绑定另一个应用。

| 插件 | 收起时直接可读 | 悬停 | 点击 | 数据来源 |
| --- | --- | --- | --- | --- |
| 应用直看 | 应用图标、窗口数、前台标记 | 应用名、窗口状态 | 详情页可切回应用 | 新增按实例授权的窗口状态 |
| 网速 | 下载速度短值，如 8.4M | 上下行完整数值与单位 | 展开趋势图 | 已有 `system.network.read` |
| 媒体 | 播放或暂停标记 | 曲名、艺人 | 展开控制面板 | 已有 `media.read`，控制另需 `media.control` |
| 下载任务 | 剩余任务数、总进度环 | 当前进度与剩余时间 | 展开任务列表 | 需要下载器提供接口或事件 |

插件中心提供常驻、仅活动时显示、仅异常时显示、排序和停用。应用直看可切换为「单击直接切回」，必须由用户显式选择并授权。默认单击打开详情。悬停圆岛时暂停主岛的自动展开计时，移回主岛再恢复。

## 2. 一个实例提供摘要和详情

新增 `kind: "extension"` 和 `slot: "island.circle@1"` 的组合。一个实例有一个稳定的 `instanceId`、一份设置、一个脚本运行环境和一份数据订阅。圆岛摘要由原生绘制，详情复用 TSX。无需另外安装展开卡片，也不占用 `island.expanded@1` 的名额。

应用直看示例的 manifest 如下。此例只读取状态，切回动作留给单独授权的版本。

```json
{
  "id": "dev.local.app-glance",
  "name": "应用直看",
  "version": "1.0.0",
  "kind": "extension",
  "slot": "island.circle@1",
  "entry": "widget.tsx",
  "permissions": ["app.status.read"]
}
```

建议的 SDK 类型如下。中心只选一种表达方式，进度环可以叠加。短值和角标不同时出现。

```ts
type CircleFace =
  | { icon: "boundApp" | `assets/${string}.png`; badge?: number; value?: never }
  | { value: string; icon?: never; badge?: never }

type CircleSummary = CircleFace & {
  state: "idle" | "active" | "warning" | "error" | "unknown"
  hint: string
  progress?: number
}

interface BoundApp {
  status: "unbound" | "loading" | "ready" | "unavailable" | "denied"
  name: string | null
  windowCount: number | null
  foreground: boolean | null
}
```

在 SDK 的 `circle()` 中沿用 `widget()` 的详情视口和渲染流程。摘要函数只读数据，不执行动作。例中的 320 × 160 DIP 是详情内容区，圆岛直径由宿主按当前主岛高度确定。

```tsx
import { circle, kong } from "@kong/widget"

export default circle({
  size: [320, 160],
  summary() {
    const app = kong.app
    if (app.status !== "ready" || app.windowCount === null)
      return { icon: "boundApp", state: "unknown", hint: "暂无窗口数据" }
    const count = app.windowCount
    return {
      icon: "boundApp",
      state: count > 0 ? "active" : "idle",
      ...(count > 0 ? { badge: count } : {}),
      hint: [app.name, count + " 个窗口", app.foreground ? "前台" : ""]
        .filter(Boolean).join(" · ")
    }
  }
}, () => (
  <panel class="p-3 gap-2">
    <text class="truncate font-bold">{kong.app.name ?? "应用直看"}</text>
    <text>{kong.app.windowCount === null ? "暂无窗口数据" :
      "可见窗口 " + kong.app.windowCount}</text>
  </panel>
))
```

建议限制 `badge` 为非负整数，大于 99 显示 99+。进度范围为 0 到 1，缺省时不画环。短值按实测字宽适配，最多 4 个字符，完整读数放在 `hint`，最多 80 个字符。图标只取绑定应用或包内已校验的 PNG。宿主绘制悬停反馈、背景和警告符号，状态不能只靠颜色区分。

## 3. 监控应用的边界

1. **窗口状态。** 从 `dock_sources::RunningApps()` 提取共享的窗口快照服务，Dock 关闭时圆岛也能订阅。用户在宿主的选择器里绑定目标，按稳定应用标识匹配，避免按短文件名或临时 PID 匹配。采集器按应用聚合窗口，过滤后向对应实例投递名称、窗口数和前台标记。插件不能读取全量窗口、标题、句柄、路径或命令行。
2. **后台运行。** 没有可见窗口的程序可能在托盘运行。窗口数为 0 只表示没有符合条件的窗口。确需判断进程存活时，增加针对绑定应用的进程状态来源，读取失败返回未知。多进程应用不把子进程数当成窗口数。
3. **应用内部状态。** 构建进度、聊天未读数、录制状态等需要应用公开接口、官方扩展或用户启用的本地连接器。宿主按数据源授权和路由。没有有效事件、连接中断或数据过期时显示未知，不能把未知当成 0、空闲或已完成。
4. **快捷操作。** `app.status.read` 只读。建议新增 `app.activate`，仅允许真实点击后切回已绑定的应用。执行前重新核对应用身份与授权。圆岛点击由宿主消费，面板中的按钮按现有动作请求链路转发。禁用、换绑、撤权后立即清理旧摘要、图标、详情帧与订阅，拒收旧绑定的迟到消息。

## 4. 原生接入

| 位置 | 改动 |
| --- | --- |
| `kong-plugin-sdk/schema/contract.json`、`schema/fields.json`、`schema/actions.json` | 新增插槽与 `extension.islandCircle` 能力，按需声明和生成数据、动作与权限表。用 `src/generate.mjs` 更新生成文件 |
| `kong-plugin-sdk/src/index.js`、`index.d.ts`、`bridge.js` | 暴露 `circle()`，在提交结果中携带摘要，分开追踪摘要与详情依赖 |
| `kong-render/src/retained.rs`、`ffi.rs`、`widget_host.cpp` | 校验摘要和提交序号。仅圆岛包可提交摘要。支持只更新摘要，详情未变时保留上一帧 |
| `widget_catalog.cpp`、`plugin_instance_registry.cpp`、`embedded_widget_host.cpp` | 校验插槽与权限，管理实例、绑定和预热。把摘要与详情帧交给同一 `PluginView` |
| `plugin_data_service.h`、`desktop_application.cpp`、`dynamic_island_session.cpp` | 汇总各屏打开的实例 ID，按实例过滤应用数据。只用现有的 `Expanded()` 布尔值会同时唤醒无关插件 |
| `task_circles.h`、`island_window.cpp` | 在 `RefreshTaskCircles()` 合并内置和插件入口，复用 `TaskCircleLayout` 排列、命中和玻璃面板。新增通用详情页 `IslandPage::PluginCircle` |
| `ui/plugin-settings.js`、`ui/plugin-center.js` | 增加圆岛分类、添加实例、绑定应用、排序、可见条件和诊断 |

宿主在实例协调时启动并预热圆岛插件，收起主岛时由原生层绘制短值、状态、角标和进度。悬停显示提示，点击进入独立详情页，点击、滚轮和键盘输入转发给插件。窗口应用监控只读取已绑定路径匹配的可见窗口数量和前台标志。当前样例包括 `plugins/island-circle-network.kong` 和 `plugins/island-circle-app-monitor.kong`。应用状态包的原生安装预检通过，SDK 模拟检查通过。

当前实现还支持两种可选的快速路径。摘要可以携带 `detail: { template: "metrics", title, metrics }`，由原生窗口直接绘制最多 8 行指标，适合网络速率和窗口数量等简单详情。摘要也可以携带 `style: { background, accent }`，自定义收起圆岛入口的背景和强调色。复杂详情继续使用 TSX 场景和 SDK 的 `animate`、`transition` 属性，主岛外壳的形状、速度和回弹仍由 `island.theme@1` 控制。

### 布局与输入

现有 `TaskCircleLayout` 的间距为 6 DIP，直径最多 38 DIP，随主岛展开缩入右侧。保持同一个分层窗口，透明间隙允许点击穿透。当前玻璃接口 `material_api.h` 的 `panels[8]` 要留一块给主岛。内置和插件圆岛合计最多分配 7 块，还需按屏幕可用宽度缩减。超出时最后一格放「+N」，点击进入全部圆岛列表。没有可用格时在主岛菜单保留入口。绘制、命中、玻璃和动画关键帧共用同一份可见列表。

每个窗口独立保存 `activeCircleId`。鼠标按下时记住实例 ID，抬起时复核，列表发生重排也不会误开另一个圆岛。详情打开期间只更新数据，不因角标清零而强制收起。实例禁用或卸载时关闭对应详情，清除悬停和按下状态。通知或复制反馈暂时隐藏圆岛时保留实例状态。

### 首帧与动画

沿用 `WidgetHost::Warm()` 异步准备详情。先设置视口、设置和授权快照，再发起预热。只有收到有效提交并取得可绘制的场景或位图才能标为就绪。占位省略号与 `Warm()` 返回都不能当成就绪信号。

收起时只保留摘要依赖。数据变化时合并更新，隐藏的面板不跑逐帧动画。点击后宿主立即执行展开，首帧使用同一绑定版本的缓存或原生摘要占位，随后提交详情。插件提供状态语义，主题决定分离、融合、悬停和提醒动效。角标变化只触发局部重绘，增删或换序才重算布局。减少动态效果时直接切换到目标几何。

## 5. 验收顺序

1. 用网速圆岛验证现有数据源、短值、悬停和独立详情页，保持主岛原有音乐与展开卡片布局。
2. 用两个应用直看实例验证绑定隔离、前后台切换、多窗口、最小化、托盘、换绑、撤权与多屏操作。关闭 Dock 后仍能更新。
3. 同时启用 Docker 和多个插件，测试不同缩放、溢出、间隙穿透、按下后重排、通知抢占与恢复。
4. 分别记录冷启动、已预热和数据源离线时从点击到首个动画帧、首个有效详情帧的耗时。已预热时首个可展示内容的动画帧应使用缓存。慢插件不得阻塞主岛，加载占位不计入有效详情帧。
