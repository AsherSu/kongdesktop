# Kongdesktop 插件开发手册

> 本文记录 V1 性能样式插件。编写独立组件请看 [V2 快速开始](V2.md)，支持 TSX、`kong.cpu.usage` 和桌面多实例。

当前客户端有两条绘制路径。默认使用原生组件。性能监控支持把同一个桌面窗口的内容切换成脚本插件。时间、日历、天气等其他组件仍走原来的 C++ 路径。

打开普通预览窗口时读取本机数据。

## 1. 先运行，再读代码

从仓库根目录用 PowerShell 执行。已构建的程序在 `build-artifacts/native-rebuild/component-plugins`。如果没有这个目录，先看第 7 节。

```powershell
$bin = 'build-artifacts/native-rebuild/component-plugins'
& "$bin/KongPluginPreview.exe"
```

这是普通的独立窗口。双击切换圆环和进度条，拖动窗口边缘检查布局，最小化后暂停更新。预览不会创建桌面组件，也不会写入个人组件设置。

要在真实客户端查看，退出正在运行的旧版客户端，以免单实例机制把启动请求交给旧进程。运行同目录的 `KongdesktopShell.exe`，进入 **桌面组件 → 性能 → 设置 → 渲染方式 → 脉冲仪表盘**。在组件列表里开启性能组件。每个实例独立选择插件，切回“原生”可恢复原有样式。内置示例随客户端编译，不支持卸载。

## 2. 写一个自己的版本

需要 Node.js 22.13 或更新版本。选择一个空目录和自己的插件标识。以下步骤在仓库根目录执行。

```powershell
$bin = 'build-artifacts/native-rebuild/component-plugins'
$project = 'build-artifacts/my-first-widget'
$package = "$project.kong"
node kong-plugin-sdk/cli.mjs init $project dev.learning.pulse
node kong-plugin-sdk/cli.mjs check $project "$bin/KongPluginHost.exe"
node kong-plugin-sdk/cli.mjs pack $project $package
& "$bin/KongPluginPreview.exe" $package
```

打开生成的 `widget.js`。试着把 CPU 的 `#65E6CE` 改成 `#FF8A52`，把 `durationMs` 从 480 改成 900，再把 `easeOutCubic` 改成 `linear`。重新执行 check、pack 和预览即可，无需重编客户端。check 依次送入模拟挂载、更新和双击，输出每帧的绘制指令数量与动画状态。它直接调用宿主检查自己的开发源码，运行陌生包请使用带 AppContainer 的预览或客户端。

准备好后在性能设置里选择 **安装插件**，打开生成的 `.kong`，核对名称、ID、版本和权限，再手动选择“我的仪表盘”。安装不会自动替换当前原生样式。

- 更新时保持 ID，递增 manifest 中的版本，例如从 1.0.0 到 1.1.0，重新打包并安装。正在使用该插件的实例都会刷新。
- 使用外部插件时可以点“回滚”恢复上一次安装的版本。仅保留上一份包，成功回滚后消耗该备份。
- “卸载”会移除插件和备份，当前使用它的窗口回到原生视图。切换渲染方式只影响当前实例。
- 文件操作失败或当前版本不合要求时，不切换到新包。若程序启动后发现包丢失、脚本运行失败或进程被中断，性能组件显示原生视图并在设置中提示。

## 3. 从 Java 开发者的角度看

| 文件 | 对应的职责 |
| --- | --- |
| [manifest.json](../native-rebuild/apps/shell/plugins/performance/manifest.json) | 声明 ID、版本、扩展点和只读权限 |
| [widget.js](../native-rebuild/apps/shell/plugins/performance/widget.js) | 编写业务展示和事件处理，返回组件树 |
| [widget.d.ts](widget.d.ts) | SDK 类型定义，类似接口与 DTO |
| [widget_catalog.cpp](../native-rebuild/apps/shell/plugins/widget_catalog.cpp) | 校验、发现和注册插件 |
| [plugin_installer.cpp](../native-rebuild/apps/shell/plugins/plugin_installer.cpp) | 本地确认、版本检查和文件替换 |
| [performance_session.cpp](../native-rebuild/apps/shell/performance_session.cpp) | 现有数据服务与插件宿主之间的适配层 |
| [widget_host.cpp](../native-rebuild/apps/shell/plugins/widget_host.cpp) | 进程生命周期、权限过滤、异步消息、指令校验和绘制 |
| [main.rs](../kong-render/src/main.rs) | 在独立进程内执行 QuickJS，管理脚本和输入 |
| [lib.rs](../kong-render/src/lib.rs) | Taffy 布局、数据绑定、动画与绘制指令 |

跟踪一条数据时，从 `PerformanceSession::Impl::Updated` 开始。系统采样进入 `SendSample`，宿主根据包声明过滤字段。Rust 把允许的数据填入已保留的节点。只有绘制结果变化时才向客户端发送新的绘制列表。C++ 在窗口的 draw 回调中复用这份列表，保留原有的玻璃、缩放、拖动和右键菜单。

## 4. 插件开发协议 v1

一个项目包含 `manifest.json`，同时在以下三种入口里选一个。SDK 将入口和清单打成单文件 JSON 容器，后缀为 `.kong`。没有解压、外部依赖或运行时模块加载。

| 入口 | 使用场景 |
| --- | --- |
| `widget.js` | 需要自定义逻辑、布局、事件 |
| `widget.ts` | 同上，使用 Node 内置的类型擦除，仅支持可擦除语法，不负责类型检查 |
| `scene.json` | 手写或由 AI 生成的声明式组件树，自动绑定数据 |

清单的七个字段全部必填。当前只开放一个扩展点和一个数据目标。

```json
{
  "apiVersion": 1,
  "id": "dev.learning.pulse",
  "name": "我的仪表盘",
  "version": "1.0.0",
  "point": "desktop:widget:create",
  "target": "performance",
  "permissions": ["system.cpu.read"]
}
```

ID 用小写反向域名，`kong.*` 留给官方。声明 `system.cpu.read`、`system.memory.read`、`system.gpu.read` 分别获得 `cpu`、`memory`、`gpu` 字段。没有声明的字段不会进入脚本进程，采集暂时不可用时字段值为 null，绑定的数值显示“—”。

最小脚本如下。使用它时只需 CPU 读取权限。

```js
let rings = true
const widget = {
  bindingsOnly: true,
  render({ event }) {
    if (event === "click") rings = !rings
    const gauge = { id: "processor", bind: "cpu", color: "#65E6CE", durationMs: 500 }
    return Column({
      padding: 12, gap: 8, background: "#152337", radius: 18,
      children: [
        Text({ text: "CPU", height: 26, size: 16 }),
        rings ? Ring(gauge) : Bar(gauge)
      ]
    })
  }
}
```

同一个示例也能写成没有交互的 `scene.json`。替换入口时只保留一种文件。

```json
{
  "type": "column", "padding": 12, "background": "#152337", "radius": 18,
  "children": [
    {"type":"text","text":"CPU","size":16,"height":26},
    {"type":"ring","id":"processor","bind":"cpu","color":"#65E6CE","durationMs":500}
  ]
}
```

### 事件、布局和动画

- `render({width, height, data, event})` 同步返回组件树。宽高是 DIP。事件为 mount、resize、click、resume、update。为避免与拖动冲突，桌面双击才触发 click。
- `bindingsOnly: true` 适合固定结构。普通数据变化只更新 bind 对应的绘制指令，不执行 JS 或重新计算布局。若布局或颜色依赖数值判断，去掉该选项，在 render 中读取 data。
- `Row` 横向排列，`Column` 和 `Box` 纵向排列。用 width、height、padding、gap、background、radius 控制几何和背景。未指定尺寸的子节点平分可用主轴空间。颜色格式为 #RRGGBB。
- `Text` 可显示 text 或绑定百分比。Ring、Bar 使用独立的 id 追踪动画，设置 bind 或 0 至 100 的 value。size 用于文字大小或线条厚度。动画支持 linear、easeOutCubic、easeInOutQuad，最长 2000 毫秒。
- V1 采用受限节点、显式数据绑定、完整校验后再替换场景的做法。V2 已适配 [unmde/weaver](https://github.com/unmde/weaver) 的 TSX 框架和样式编译器。运行时无需外部 AI 服务。
- 限制为每包 64 KiB、每帧场景 JSON 32 KiB、64 个节点、每个容器至多 16 个子节点、根以下最多 8 层、标签至多 96 个 UTF-16 单元。超限会触发回退。

## 5. 本地管理和进程隔离

在实际用户数据目录的 `Plugins` 子目录内，每个插件一个 `<id>.kong`，升级备份为 `<id>.kong.previous`。内置示例和最多 15 个本地包可同时出现在列表中。保存的是每个实例的插件 ID，原生样式、配色仍留在该实例的 `.look` 文件内。

也可以用命令行操作离线配置。把最后一个参数换成客户端设置里显示的用户数据目录，重启后刷新。升级增加权限时必须核对清单并追加 `--allow-new-permissions`。

```powershell
node kong-plugin-sdk/cli.mjs install $package $profile
node kong-plugin-sdk/cli.mjs rollback dev.learning.pulse $profile
node kong-plugin-sdk/cli.mjs uninstall dev.learning.pulse $profile
```

每个活动插件实例运行一个 Rust 进程。Windows AppContainer 不申请网络能力，Job Object 限制进程数为 1、进程提交内存为 96 MiB，关闭宿主时回收。QuickJS 堆上限 12 MiB，栈上限 384 KiB，加载与渲染使用 100 和 30 毫秒的中断预算。管道另有 3 秒看门狗。原生窗口在 UI 线程绘制，读写管道在后台执行。不可见时暂停发送更新。

开发包允许本地导入。手动导入不验证商城签名，仅安装自己编写或来源可信的包。当前脚本没有 Node、文件、网络或 Win32 调用接口。隔离措施尚未经过独立安全审计。

## 6. 通过 Java 服务投稿和分发

沿用现有 `kong_store_publication` 投稿和管理员审核。插件通过 `plugin` 类型提交，免费，清单和脚本作为小型 JSON 存在已有 metadata_json 内，连同上架资料最多 60 KiB。作者 ID 最多 38 个字符，服务端会给 ID 加上账号命名空间。内置示例先用 init 复制为自己的 ID。

1. 部署修改后的 yudao-module-kong 与 kong-admin。后端使用单独的 Ed25519 签名私钥，配置项 `kong.plugin.signing-key` 为 PKCS#8 DER 的 Base64。通过密钥管理服务注入。缺少私钥时下载接口返回 503。客户端工具需预先从可信渠道取得对应的公钥 PEM 文件。
2. 设置开发环境变量 `KONG_TOKEN`、`KONG_AUTHOR`、`KONG_INTRO`。令牌为现有账号的访问令牌，不带 Bearer 前缀。以下命令中的 origin 为 HTTPS 服务地址，不带末尾斜杠。
3. 发布者执行 publish，后台管理员在商城投稿审核中查看权限和源码。通过后目录列出发布记录。脚本在后台以文本显示。
4. 下载方设置 `KONG_PUBLIC_KEY` 为可信公钥 PEM 的路径。download 验证平台签名和发布记录 ID，成功后写出 .kong。在客户端导入刚验证的文件。

```powershell
node kong-plugin-sdk/cli.mjs publish $package $origin
node kong-plugin-sdk/cli.mjs catalog $origin
node kong-plugin-sdk/cli.mjs download $origin $publicationId .\verified.kong
```

投稿沿用 POST /api/store/uploads 和 POST /api/store/publications。目录为 GET /lume/store/plugins/manifest.json，签名包为 GET /lume/store/plugins/{id}/download。目录只传上架元数据。脚本在审核通过后按发布记录签名下载。

目前在线流程由 CLI 执行，尚无客户端在线插件商店页面、后台自动更新或付费购买。用户有最后的安装选择权。脚本包在本地作为普通文件保存，下载验签不覆盖之后的文件修改。

## 7. 从源码构建和验证

Windows x64 环境下使用 VS 2022 x64 Developer PowerShell、CMake 3.25+、Ninja、Node.js 22.13+ 和 Rust MSVC 工具链。实验验证使用 Rust 1.90。CMake 会调用 Cargo 和 Node，首次构建需要本机依赖缓存或网络。

```powershell
$bin = 'build-artifacts/native-rebuild/component-plugins'
cmake -S native-rebuild -B $bin -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build $bin --parallel 8 --target KongdesktopShell KongPluginPreview kongdesktop-widget-plugin-test kongdesktop-performance-session-test kongdesktop-desktop-performance-test kongdesktop-widget-canvas-test
ctest --test-dir $bin -R 'widget-canvas-test|widget-plugin-test|performance-session-test|desktop-performance-test' --output-on-failure
cargo test --manifest-path kong-render/Cargo.toml --locked
node --test kong-plugin-sdk/cli.test.mjs native-rebuild/ui/tests/widget-plugins.test.js native-rebuild/ui/tests/native-performance.test.js
```

桌面集成测试会创建临时窗口并使用独立配置。预览程序与客户端均需同目录的 `KongPluginHost.exe`。发布安装包另需原有构建与签名步骤。

如需对比首次绘制和双击后的结果，可输出两张固定数据的位图。

```powershell
& "$bin/KongPluginPreview.exe" $package "$bin/first.bmp" "$bin/second.bmp"
```

这里使用正式插件协议，请从本目录的 CLI 开始。
