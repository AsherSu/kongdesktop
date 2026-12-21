# Package the Windows Release targets without the local-only mpv validation runtime.
#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$native = Split-Path $PSScriptRoot -Parent
$root = Split-Path $native -Parent
$build = Join-Path $root 'build-artifacts/native-rebuild/release'
$packaging = Join-Path $native 'packaging'
$work = Join-Path $root 'build-artifacts/github-release'
$out = Join-Path $work 'assets'
$iscc = @(
    $env:KONGDESKTOP_ISCC
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source
) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
if (!$iscc) { throw 'Install Inno Setup 6 or set KONGDESKTOP_ISCC.' }

$version = (Select-String -Path "$build/CMakeCache.txt" -Pattern '^CMAKE_PROJECT_VERSION:STATIC=(\d+\.\d+\.\d+)$').Matches.Groups[1].Value
if (!$version -or !(Select-String -Path "$packaging/KongdesktopSetup.iss" -Pattern "^AppVersion=$([regex]::Escape($version))$" -Quiet)) {
    throw 'Check the CMake and Inno Setup versions before packaging.'
}
$name = "Kongdesktop-$version-win-x64"
$stage = Join-Path $work $name
New-Item -ItemType Directory -Path $work | Out-Null
New-Item -ItemType Directory -Path $out, "$stage/wallpaper-runtime", "$stage/licenses/music-online" | Out-Null

# Pin the signed file behind the rotating Evergreen bootstrapper link.
$bootstrapper = Join-Path $work 'MicrosoftEdgeWebView2Setup.exe'
$url = 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/4bc20d94-f9f6-4fe1-bc75-0d3a6987e74e/MicrosoftEdgeWebview2Setup.exe'
Invoke-WebRequest -Uri $url -OutFile $bootstrapper -MaximumRetryCount 3
$signature = Get-AuthenticodeSignature -LiteralPath $bootstrapper
if ((Get-FileHash $bootstrapper).Hash -ne '8D44F412D5E751FA5B8C894C4454897F575A9BE2872D6A50A50DF41BF9639309' -or
    $signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation,') {
    throw 'Unexpected WebView2 bootstrapper hash or publisher.'
}

. "$PSScriptRoot/signing/Signing-Common.ps1"
$products = Get-KongdesktopOwnedSigningFiles -WithoutMusicHost
foreach ($file in $products) {
    # Inno embeds the shutdown helper as a temporary file only.
    if ($file -eq 'KongdesktopSetupShutdown.exe') { continue }
    $destination = if ($file -eq 'kongdesktop-mpv-stream.dll') { "$stage/wallpaper-runtime" } else { $stage }
    Copy-Item -LiteralPath "$build/$file" -Destination $destination
}
foreach ($file in @(
    'KongdesktopCodexBridge.exe', 'Set-CodexIslandHooks.ps1', 'KongdesktopGlass.NOTICE',
    'WebView2Loader.dll', 'WebView2-LICENSE.txt', 'WebView2-NOTICE.txt',
    'KongdesktopMinimize.NOTICE.md', 'KongdesktopMinimize.SOURCES.md', 'taskbar-runtime'
)) {
    Copy-Item -LiteralPath "$build/$file" -Destination $stage -Recurse
}
Copy-Item "$native/licenses/*", "$root/LICENSE", "$root/THIRD-PARTY.md", "$root/kong-render/THIRD-PARTY-NOTICES.txt" "$stage/licenses"
Copy-Item "$native/platform/windows/widget_ui/LICENSE" "$stage/WidgetUI-LICENSE.txt"
Copy-Item "$native/platform/windows/widget_ui/SOURCES.md" "$stage/WidgetUI-SOURCES.md"
Copy-Item "$native/platform/windows/music_providers/ONLINE_PROVENANCE.md",
    "$native/platform/windows/music_providers/FOLIA-PLAYBACK-SOURCES.md",
    "$native/platform/windows/music_providers/NETEASE-API-LICENSE.txt",
    "$native/ui/music-visualizers/vendor/licenses/Folia-AGPL-3.0.txt",
    "$native/ui/music-visualizers/vendor/licenses/Folia-NOTICE.md" "$stage/licenses/music-online"
Copy-Item "$native/vendor/miniz/LICENSE" "$stage/licenses/music-online/miniz-LICENSE.txt"
Copy-Item "$native/vendor/miniz/SOURCES.md" "$stage/licenses/music-online/miniz-SOURCES.md"
@"
Kongdesktop $version (Windows x64)
解压后运行 KongdesktopShell.exe。便携版需要 Microsoft Edge WebView2 Runtime。
动态壁纸需要另行准备 wallpaper-runtime\mpv.exe 及其依赖。
此构建未签名，使用桌面通知回退模式。
"@ | Set-Content "$stage/AcceptanceNotes.txt" -Encoding utf8BOM

# Only ship CMake's UI manifest entries and verify both copies during installation.
$checks = Join-Path $work 'ui-integrity-checks.iss'
$entries = Get-Content "$build/ui/payload-manifest.txt"
if ('index.html' -notin $entries) { throw 'Missing UI entry point.' }
$lines = foreach ($relative in $entries) {
    if (!$relative -or $relative -match '(^/|(^|/)\.\.(/|$)|:|\\)') { throw "Invalid UI entry: $relative" }
    $source = "$build/ui/$relative"
    $hash = (Get-FileHash -LiteralPath $source).Hash
    foreach ($folder in 'ui', 'ui-recovery') {
        $path = "$folder\$($relative.Replace('/', '\'))"
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName("$stage\$path")) | Out-Null
        [IO.File]::Copy($source, "$stage\$path")
        "  VerifyInstalledUiFile('$($path.Replace("'", "''"))', '$hash');"
    }
}
$lines | Set-Content $checks -Encoding utf8BOM
'Kongdesktop UI integrity boundary' | Set-Content "$stage/ui-integrity.stamp" -Encoding ascii

& $iscc /Qp "/DSourceDir=$stage" "/DOutputDir=$out" "/DOutputBaseFilename=KongdesktopSetup-$version" `
    "/DIconFile=$packaging\kongdesktop.ico" "/DShutdownHelperFile=$build\KongdesktopSetupShutdown.exe" `
    "/DWebView2RuntimeInstallerFile=$bootstrapper" "/DUiIntegrityChecksFile=$checks" "$packaging\KongdesktopSetup.iss"
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed ($LASTEXITCODE)." }
[IO.Compression.ZipFile]::CreateFromDirectory($stage, "$out/$name.zip", 'Optimal', $true)
$sdk = @(Get-ChildItem "$root/dist/KongdesktopWidgetSDK-*.zip" -File)
if ($sdk.Count -ne 1) { throw 'Expected one freshly built Widget SDK ZIP.' }
Copy-Item -LiteralPath $sdk[0].FullName -Destination $out
$sums = foreach ($file in "KongdesktopSetup-$version.exe", "$name.zip", $sdk[0].Name) {
    "$((Get-FileHash -LiteralPath "$out/$file").Hash.ToLowerInvariant())  $file"
}
[IO.File]::WriteAllText("$out/SHA256SUMS.txt", ($sums -join "`n") + "`n")
