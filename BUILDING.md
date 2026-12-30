# 构建说明

## GitHub Actions 发布

将 [Windows Release 工作流](.github/workflows/release.yml) 合入默认分支后，可以通过以下方式生成 Windows x64 Release。

| 触发方式 | 结果 |
|---|---|
| 推送版本 Tag，例如先执行 `git tag v1.0.2`，再执行 `git push origin v1.0.2` | 将源码中的客户端、安装包、便携版和 SDK 版本同步为 `1.0.2`，构建该提交并发布到对应的 GitHub Release |
| 打开 **Actions → Windows Release → Run workflow**，选择分支并留空 `tag` | 默认仅打包，在本次运行的 **Artifacts** 中下载 `Kongdesktop-win-x64`。勾选 `upload_r2` 可同时上传测试包 |
| 手动运行并填写 `tag` | 将产物版本同步为 Tag 中的版本，在所选提交上创建 Tag 并发布。格式必须是 `v<major>.<minor>.<patch>`，已有 Tag 必须指向同一提交，已有同名附件不会被覆盖 |

客户端版本与构建号统一配置在 [CMakeLists.txt](native-rebuild/CMakeLists.txt) 开头的 `project(... VERSION ...)` 和 `KONGDESKTOP_RELEASE_BUILD`。在仓库根目录执行 `node native-rebuild/tools/release/bump-version.mjs 1.0.1 101` 即可同时更新两项；示例从 1.0.0 / 100 升级。省略最后一个参数时，按主、次、修订版本差值分别乘 1000000、1000、1 递增构建号，次版本和修订版本需小于 1000。发版时后端 `versionName` 与 `buildNo` 要与构建产物一致且都高于上一版。不要在正式构建目录保留更高的 `-DKONGDESKTOP_BUILD_NO` 临时覆盖值。组件包版本和 SDK 协议号独立管理。

构建产物包括 `KongdesktopSetup-*.exe`、`Kongdesktop-*-win-x64.zip`、`KongdesktopWidgetSDK-*.zip` 和 `SHA256SUMS.txt`。
Tag 用于标记提交。Tag 采用 `v1.0.2` 格式时，CI 会在编译前同步源码版本，安装程序、客户端、便携版和 SDK 文件名都会使用 `1.0.2`。Tag 版本必须高于当前源码版本，除非源码已经是同一版本。只有发布任务申请 `contents: write`，使用仓库的 `GITHUB_TOKEN`，无需配置个人令牌。

[CI 打包脚本](native-rebuild/tools/package-release.ps1) 在安装包和便携版中内置 mpv、`d3dcompiler_43.dll` 和本次编译的 `kongdesktop-mpv-stream.dll`。CI 核对压缩包和播放器文件的 SHA-256，再解开两个成品，逐文件比对并用各自的播放器和插件播放测试帧。任一步骤失败都会阻止发布。播放器随附说明见 [运行库记录](native-rebuild/vendor/wallpaper-runtime/VALIDATION-ONLY.txt)。

构建包含通知身份元数据、图标和注册脚本。未提供受信任的签名 MSIX 时使用桌面通知回退模式。便携版需要已安装 WebView2 Runtime，安装程序附带经过签名和哈希校验的微软引导程序。

### 上传到 Cloudflare R2

在 Cloudflare R2 中为目标存储桶创建仅限该桶的 **Object Read & Write** 凭据。在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中添加以下四项。使用 R2 的 S3 访问密钥，密钥值只填入 Secrets。

| 位置 | 名称 | 值 |
|---|---|---|
| Variables | `R2_ACCOUNT_ID` | Cloudflare 账户 ID，32 位十六进制字符 |
| Variables | `R2_BUCKET_NAME` | 已创建的存储桶名称，不含路径或域名 |
| Secrets | `R2_ACCESS_KEY_ID` | R2 Access Key ID |
| Secrets | `R2_SECRET_ACCESS_KEY` | R2 Secret Access Key |

`kongdesktop` 桶位于美国（US）管辖区。工作流使用 `https://<账户 ID>.us.r2.cloudflarestorage.com` 端点，通过 `--bucket` 单独传入桶名。更换存储桶时，请核对桶设置中 S3 API 的主机名。

首次验证可留空 `tag` 并勾选 `upload_r2`，文件将上传至 `builds/v<客户端版本>/<打包时间>/`，不会创建 Tag 或 GitHub Release。若存储桶公开可读，该目录也可能公开。

设置 `R2_BUCKET_NAME` 后，推送 Tag 或手动指定 Tag 的构建会在 GitHub Release 发布成功后自动同步到 `releases/v<客户端版本>/<打包时间>/`。未设置桶名时默认跳过同步，手动勾选 `upload_r2` 则要求配置完整。

目录版本取自安装包文件名，并与便携版版本核对。打包完成时间使用北京时间（UTC+8），格式为 `yyyyMMdd-HHmmss`，例如 `releases/v1.0.0/20261221-213045/`。仅重试上传时沿用原目录，重新打包时生成新的时间戳。

上传任务先校验 SHA-256，再逐个上传并回读比对安装包、便携版和 Widget SDK，最后上传 `SHA256SUMS.txt`。任务摘要会显示存储路径。上传失败时，已发布的 GitHub Release 保留。修复配置后使用 **Re-run failed jobs** 重试，同名且内容相同的对象可以复用，内容不同则中止并保留原文件。

## 本地构建

只支持在 Windows x64 上构建，产物是 x64 程序。以下版本是官方构建实际使用的版本；更新的版本通常也可以，
但不保证与官方安装包逐字节一致。

## 1. 环境

| 工具 | 官方构建版本 | 说明 |
|---|---|---|
| Windows | 10 / 11 x64 | |
| Visual Studio 2022 Build Tools | MSVC 14.44（cl 19.44.35227） | 安装“使用 C++ 的桌面开发”工作负载，包括 MSVC x64/x86 生成工具、Windows SDK、C++ CMake 工具 |
| Windows SDK | 10.0.26100.0 | 需包含 C++/WinRT 头文件（`cppwinrt/winrt/Windows.Graphics.Capture.h`），材质模块要用 |
| CMake | 3.25 或更高（官方用 4.3.2） | |
| Ninja | 1.13.2 | 或使用 Build Tools 自带的 Ninja |
| PowerShell | Windows PowerShell 5.1 或 PowerShell 7 | 构建材质 DLL、打包脚本 |
| Node.js | 22.13+ | 组件构建和界面测试，在线音乐运行库需要 24.15.0 |
| Rust 和 Cargo | x86_64-pc-windows-msvc | 编译渲染引擎和组件宿主 |
| Inno Setup | 6.x | 只用于生成安装程序（可选） |
| innounp | 任意版本 | 打包脚本用它解开安装包做校验（可选） |

首次配置时 CMake 会从 nuget.org 下载固定版本的 WebView2 SDK（1.0.2903.40，校验 SHA-256），
需要能访问网络；下载后缓存在 `build-artifacts/dependencies/`。如果代理或防火墙导致下载失败
（例如报 `SSL peer certificate ... was not OK`），可以手动下载
`https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg`，
改名为 `sdk.zip` 放到 `build-artifacts/dependencies/webview2-1.0.2903.40/`，CMake 会校验它的 SHA-256。
客户端界面使用的第三方源码与资源随仓库提供。在线音乐运行库另有固定版本的 npm 依赖；生成包含该运行库的安装包时，还需要访问 npm、Node.js 下载站以及锁文件记录的上游地址。

### 本地一键打包与重启

先按本节准备构建工具和 SDK 依赖，然后从仓库根目录使用 PowerShell 7：

```powershell
pwsh -NoProfile -File .\native-rebuild\tools\package-local.ps1 -Configuration Debug
pwsh -NoProfile -File .\native-rebuild\tools\package-local.ps1 -Configuration Release
```

选择其中一条即可。脚本自动查找并初始化 MSVC x64 环境，配置、编译并执行发布载荷检查。Debug 输出便携 ZIP；Release 输出安装包、便携 ZIP、Widget SDK 和 SHA256 清单。每次输出到独立的 `build-artifacts\local-packages\<配置-时间-随机标识>\assets\`，上级目录的 `source.txt` 记录提交号及工作区是否有未提交修改。Release 打包需要 Inno Setup 和 PowerShell 7；缺少缓存时需要网络。如果已有 `build-artifacts\github-release\verify\innounp.zip` 或 `build-artifacts\github-release\MicrosoftEdgeWebView2Setup.exe`，会校验固定哈希后复用，WebView2 引导程序还会验证微软签名。

打包时的产物校验：

- Debug：便携 ZIP 的文件数量和每个文件的 SHA256 与暂存目录一致。
- Release：分别解开安装包和便携 ZIP，逐文件对照，并验证 mpv 能够播放。

任一步失败时脚本会报错退出，本次输出目录中的文件不可使用。

这些是未签名的本地包，不会上传或发布；工作区有未提交修改时会提示，不能作为可追溯的正式发布。打包不会自动启动或停止客户端。

重启指定构建目录中的客户端：

```powershell
pwsh -NoProfile -File .\native-rebuild\tools\restart-local.ps1 -Configuration Debug
pwsh -NoProfile -File .\native-rebuild\tools\restart-local.ps1 -Configuration Release
```

选择其中一条即可。脚本只处理对应 `build-artifacts\native-rebuild\debug` 或 `release` 中的 Shell，先请求正常退出，最多等待 8 秒，超时不强制终止；启动后确认进程在 3 秒内没有退出且能够响应。它运行的是构建目录中的程序，不是 `local-packages` 里打出的包，请先完成对应配置的构建。客户端使用单实例机制，若当前会话运行的是其他路径的客户端，脚本会报错并保留它；请先正常退出该实例。新进程仍使用客户端当前配置的数据目录。

## 2. 编译

客户端后端地址统一配置在 [service-endpoints.js](native-rebuild/ui/service-endpoints.js) 的 `BACKEND_ORIGIN`。
填写 `https://` 加域名，使用默认端口 443，末尾不加斜杠。修改后重新构建客户端并重新生成音乐运行库下载清单。
CMake 会同步生成原生端点和界面资源访问策略。后端的 `kong.issuer`、`kong.account-origin` 和 `kong.static-origin` 需与该地址一致。

在 “x64 Native Tools Command Prompt for VS 2022”（或先运行 `vcvars64.bat`）里，进入本仓库根目录：

```bat
chcp 65001
npm ci --prefix kong-plugin-sdk
cd native-rebuild
cmake --preset windows-release
cmake --build --preset windows-release
```

`chcp 65001` 让 Ninja 正确识别中文系统下编译器的依赖输出，建议保留。

产物在 `build-artifacts/native-rebuild/release/`（与 `native-rebuild/` 同级）。主要文件：

- `KongdesktopShell.exe`：主程序；`KongdesktopLauncher.exe`：启动器
- `KongdesktopMusicHost.exe`、`KongdesktopIconHost.exe`、`KongdesktopMinimizeHost*.exe`：辅助进程
- `KongdesktopGlass.dll`：材质；`kongdesktop-mpv-stream.dll`：mpv 插件
- `ui/`：界面网页资源；`taskbar-runtime/`：任务栏核心

直接运行 `KongdesktopShell.exe` 即可启动。在本地构建目录中测试动态壁纸时，从仓库根目录执行以下 PowerShell 命令。CI 构建的安装包和便携版已自动完成这一步。

```powershell
Expand-Archive native-rebuild/vendor/wallpaper-runtime/windows-x64.zip build-artifacts/native-rebuild/wallpaper-runtime
```

默认发布保留桌面媒体控件，省略仅供内置播放器验证的可视化、特效和播放器页面资源。需要运行 `kongdesktop-music-webview-resources-test` 时，在 `native-rebuild` 下执行 `cmake --preset windows-release -DKONGDESKTOP_PLAYER_ASSETS=ON` 后重新构建。该选项只改变资源清单，普通启动仍不启用内置播放器。切回常规构建时显式指定 `-DKONGDESKTOP_PLAYER_ASSETS=OFF` 并重建。旧快捷方式使用的 Launcher 会把参数原样转交同目录的 Shell。

## 3. 测试

```bat
ctest --preset windows-release
```

界面测试（在 `native-rebuild/ui/` 下）：

```bat
node --test tests/
```

部分测试依赖桌面环境（真实窗口、显卡、Edge），在无桌面的环境中会失败或跳过。

## 4. 生成安装程序（可选）

在线音乐运行库的源码位于 `native-rebuild/music-runtime/`，Folia 适配器原始源码、修改记录和许可保存在其 `vendor/` 下。生成运行库需要官方 Node.js 24.15.0，在 `native-rebuild/` 下运行：

```powershell
.\tools\build-folia-runtime.ps1 -Destination ..\build-artifacts\music-runtime-stage -NodePath 'C:\Program Files\nodejs\node.exe'
```

目标目录须为空。构建脚本使用锁文件安装依赖，生成运行库清单并核对哈希。打包时可以通过 `-MusicRuntimeRoot <运行库目录>` 复用已验证的运行库。

需要 Inno Setup 6 和 innounp。默认在 `%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe` 和 WinGet 的 innounp 位置查找，
也可以用环境变量 `KONGDESKTOP_ISCC`、`KONGDESKTOP_INNOUNP` 指定。还需要上一节提到的 `wallpaper-runtime/mpv.exe`。

正式打包需要干净的 Git 工作区，脚本会记录源码提交号。如需保留未提交修改进行本地验收，可在下方命令末尾加上 `-AllowDirtySource`。在仓库根目录执行以下命令。

```bat
cd native-rebuild
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\scripts\package-original-pages.ps1 ^
  -IncludeWallpaperValidationRuntime -WallpaperValidationOnly -VerificationMode Quick -OutputDirectory <输出目录>
```

### 独立 Widget SDK

配置好 Windows Release 后，在 `native-rebuild` 目录执行以下命令。需要 Python 3、Node.js 22.13+ 和 Rust 的 x64 MSVC 工具链。

```bat
npm ci --prefix ..\kong-plugin-sdk
cmake --build --preset windows-release --target kongdesktop-widget-sdk
```

此目标会先构建 `KongPluginHost.exe`、`KongPluginPreview.exe` 和 `KongPluginBenchmark.exe`，再生成 `dist/KongdesktopWidgetSDK-1.0.0.zip`。若同一目录已有匹配版本的三个程序，也可以从仓库根目录执行 `python kong-plugin-sdk/build-sdk-package.py --host "路径\KongPluginHost.exe"`。缺少任一程序时打包会中止，原有 ZIP 保持不变。解压后按 `README-SDK.md` 运行示例。

SDK ZIP 包含 `kong-skills/` 下的路由、可分发设计技能、参考资料、辅助脚本和许可文件，排除仅供本机使用的 `third-party/local/`。组件开发入口为 `kong-skills/kong-widget/SKILL.md`，兼容入口为 `kong-widget/SKILL.md`。视觉入口为 `kong-skills/kong-design-router/SKILL.md`。解压后用 `node cli.mjs skills "像素风" --json` 检查路由。

## 5. 重新生成音乐特效包（可选）

`native-rebuild/ui/music-visualizers/vendor/`、`ui/music-effects/reference/` 等目录里的 `.js`
是由同目录 `source/` 下的原始源码用 esbuild 0.25.12 生成的，生成脚本在 `native-rebuild/ui/tools/`。
直接使用已生成的文件即可构建；要修改特效时：

```bat
set KONGDESKTOP_ESBUILD_PATH=<esbuild 0.25.12 的 node_modules/esbuild 目录>
node tools/extract-music-3d.mjs
node tools/extract-music-3d.mjs --check
```

各目录的 `manifest.json` 记录了所有输入和输出的 SHA-256，`--check` 会逐字节核对。

## 6. 目录结构

| 目录 | 内容 |
|---|---|
| `native-rebuild/apps/` | 各程序入口：shell（主程序）、launcher、music-host 等 |
| `native-rebuild/core/` | 与平台无关的模型与逻辑 |
| `native-rebuild/platform/windows/` | Windows 实现：窗口、壁纸、任务栏、组件、材质、音乐协议 |
| `native-rebuild/ui/` | 设置与音乐界面（WebView2 页面，原生 ES 模块，无需打包） |
| `native-rebuild/music-runtime/` | 在线音乐运行库、固定依赖清单与 Folia 适配器源码 |
| `native-rebuild/vendor/` | 随附的第三方代码与运行时 |
| `native-rebuild/tests/` | 单元测试与打包脚本 |
| `native-rebuild/packaging/` | Inno Setup 安装脚本 |
| `native-rebuild/cmake/` | CMake 模块 |
