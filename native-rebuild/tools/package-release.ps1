# Package and verify the Windows Release targets.
#Requires -Version 7.0
param(
    [switch]$CheckInputsOnly,
    [switch]$DebugPortable,
    [string]$WorkDirectory = '',
    [string]$UnpackerArchive = '',
    [string]$BootstrapperFile = ''
)

$ErrorActionPreference = 'Stop'
$native = Split-Path $PSScriptRoot -Parent
$root = Split-Path $native -Parent
$vendor = "$native/vendor/wallpaper-runtime"
$archive = "$vendor/windows-x64.zip"
$verifier = "$native/tests/scripts/verify-release-payload.ps1"
& "$PSScriptRoot/stage-licenses.ps1" -CheckInputsOnly
$inputs = @($archive, "$vendor/VALIDATION-ONLY.txt", $verifier)
$missing = @($inputs | Where-Object { !(Test-Path -LiteralPath $_ -PathType Leaf) })
if ($missing.Count) {
    throw "Missing release inputs. Check that these files are committed:`n$($missing -join "`n")"
}
if ((Get-FileHash -LiteralPath $archive).Hash -ne '061797E5BE3FA24979B8F50B887C769748CCF79715139519E36E8EA9CEB02BE0') {
    throw 'Unexpected wallpaper runtime archive.'
}
if ($CheckInputsOnly) {
    Write-Host 'Verified wallpaper runtime archive, license files and release verifier.'
    return
}

$configuration = if ($DebugPortable) { 'debug' } else { 'release' }
$build = Join-Path $root "build-artifacts/native-rebuild/$configuration"
$packaging = Join-Path $native 'packaging'
$work = if ($WorkDirectory) { [IO.Path]::GetFullPath($WorkDirectory) } else { Join-Path $root 'build-artifacts/github-release' }
$out = Join-Path $work 'assets'
if (!$DebugPortable) {
    $iscc = @(
        $env:KONGDESKTOP_ISCC
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
        (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source
    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
    if (!$iscc) { throw 'Install Inno Setup 6 or set KONGDESKTOP_ISCC.' }
}

$version = (Select-String -Path "$build/CMakeCache.txt" -Pattern '^CMAKE_PROJECT_VERSION:STATIC=(\d+\.\d+\.\d+)$').Matches.Groups[1].Value
if (!$version -or (Get-Item "$build/KongdesktopShell.exe").VersionInfo.ProductVersion -ne $version) {
    throw 'Rebuild the desktop client to match the CMake version before packaging.'
}
$expectedType = if ($DebugPortable) { 'Debug' } else { 'Release' }
if (!(Select-String -Path "$build/CMakeCache.txt" -Pattern "^CMAKE_BUILD_TYPE:STRING=$expectedType$" -Quiet)) {
    throw "Expected a $expectedType build."
}
$name = if ($DebugPortable) { "KongdesktopDebug-$version-win-x64" } else { "Kongdesktop-$version-win-x64" }
$stage = Join-Path $work $name
if (!(Select-String -Path "$build/CMakeCache.txt" -Pattern '^KONGDESKTOP_NOTIFICATION_IDENTITY:BOOL=ON$' -Quiet)) {
    throw 'Reconfigure the Release build with KONGDESKTOP_NOTIFICATION_IDENTITY=ON.'
}
New-Item -ItemType Directory -Path $work | Out-Null
New-Item -ItemType Directory -Path $out, $stage | Out-Null
& "$PSScriptRoot/stage-licenses.ps1" -Stage $stage

$runtime = "$stage/wallpaper-runtime"
[IO.Compression.ZipFile]::ExtractToDirectory($archive, $runtime)
$pinned = @{
    'mpv.exe'            = '3BA74E88277E76E830967BEA421E63492A43603F6950858B1217CC57C2D1A4E5'
    'd3dcompiler_43.dll' = '4B074A3976399DC735484F5D43D04B519B7BDEE8AC719D9AB8ED6BD4E6BE0345'
}
foreach ($file in $pinned.Keys) {
    if ((Get-FileHash "$runtime/$file").Hash -ne $pinned[$file]) { throw "Invalid wallpaper runtime: $file" }
}
Copy-Item "$vendor/VALIDATION-ONLY.txt" $runtime

# Copy only the generated metadata and logos, never an unverified MSIX left in the build tree.
$identity = "$stage/notification-identity"
New-Item -ItemType Directory -Path "$identity/Assets" | Out-Null
foreach ($file in 'AppxManifest.xml', 'identity-config.json', 'README.md', 'Identity-Common.ps1',
    'Register-NotificationIdentity.ps1', 'Remove-NotificationIdentity.ps1',
    'Assets/Square44x44Logo.png', 'Assets/Square150x150Logo.png', 'Assets/StoreLogo.png') {
    Copy-Item -LiteralPath "$build/notification-identity/$file" -Destination "$identity/$file"
}
. "$identity/Identity-Common.ps1"
$stream = [IO.File]::OpenRead("$identity/AppxManifest.xml")
try { $manifest = Read-KongdesktopIdentityXml $stream } finally { $stream.Dispose() }
Copy-KongdesktopIdentityExternalAssets $manifest $identity $stage

if (!$DebugPortable) {
    # Pin the signed file behind the rotating Evergreen bootstrapper link.
    $bootstrapper = Join-Path $work 'MicrosoftEdgeWebView2Setup.exe'
    $url = 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/4bc20d94-f9f6-4fe1-bc75-0d3a6987e74e/MicrosoftEdgeWebview2Setup.exe'
    if ($BootstrapperFile) {
        Copy-Item -LiteralPath $BootstrapperFile -Destination $bootstrapper
    }
    else {
        Invoke-WebRequest -Uri $url -OutFile $bootstrapper -MaximumRetryCount 3
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $bootstrapper
    if ((Get-FileHash $bootstrapper).Hash -ne '8D44F412D5E751FA5B8C894C4454897F575A9BE2872D6A50A50DF41BF9639309' -or
        $signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation,') {
        throw 'Unexpected WebView2 bootstrapper hash or publisher.'
    }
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
$description = if ($DebugPortable) { "Kongdesktop $version (Debug, Windows x64)" } else { "Kongdesktop $version (Windows x64)" }
@"
$description
解压后运行 KongdesktopShell.exe。便携版需要 Microsoft Edge WebView2 Runtime。
已内置 mpv 动态壁纸播放器、依赖和 Kongdesktop 流媒体插件。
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

if ($DebugPortable) {
    $zipPath = Join-Path $out "$name.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $zipPath, 'Optimal', $true)
    $zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        $files = @(Get-ChildItem -LiteralPath $stage -File -Recurse)
        $entries = @($zip.Entries | Where-Object { $_.Name })
        if ($entries.Count -ne $files.Count) { throw 'Debug ZIP file count differs from the staged payload.' }
        foreach ($file in $files) {
            $relative = [IO.Path]::GetRelativePath($stage, $file.FullName).Replace('\', '/')
            $matches = @($entries | Where-Object { $_.FullName -ceq "$name/$relative" })
            if ($matches.Count -ne 1) { throw "Missing or duplicate Debug ZIP entry: $relative" }
            $stream = $matches[0].Open()
            try { $hash = (Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
            if ($hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash) {
                throw "Debug ZIP entry hash mismatch: $relative"
            }
        }
    }
    finally { $zip.Dispose() }
    $sum = "$((Get-FileHash -LiteralPath $zipPath).Hash.ToLowerInvariant())  $name.zip"
    [IO.File]::WriteAllText("$out/SHA256SUMS.txt", "$sum`n")
    Write-Host "Verified Debug portable package: $zipPath"
    return
}

& $iscc /Qp "/DProductVersion=$version" "/DSourceDir=$stage" "/DOutputDir=$out" "/DOutputBaseFilename=KongdesktopSetup-$version" `
    "/DIconFile=$packaging\kongdesktop.ico" "/DShutdownHelperFile=$build\KongdesktopSetupShutdown.exe" `
    "/DWebView2RuntimeInstallerFile=$bootstrapper" "/DUiIntegrityChecksFile=$checks" "$packaging\KongdesktopSetup.iss"
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed ($LASTEXITCODE)." }
[IO.Compression.ZipFile]::CreateFromDirectory($stage, "$out/$name.zip", 'Optimal', $true)
$verifyArgs = @{
    Stage          = $stage
    Installer      = "$out/KongdesktopSetup-$version.exe"
    Portable       = "$out/$name.zip"
    Bootstrapper   = $bootstrapper
    ShutdownHelper = "$build/KongdesktopSetupShutdown.exe"
}
if ($UnpackerArchive) { $verifyArgs.UnpackerArchive = $UnpackerArchive }
& $verifier @verifyArgs
$sdkPath = Join-Path $root "dist/KongdesktopWidgetSDK-$version.zip"
if (!(Test-Path -LiteralPath $sdkPath -PathType Leaf)) {
    throw "Missing Widget SDK ZIP for version $version."
}
$sdkName = Split-Path -Leaf $sdkPath
Copy-Item -LiteralPath $sdkPath -Destination $out
$sums = foreach ($file in "KongdesktopSetup-$version.exe", "$name.zip", $sdkName) {
    "$((Get-FileHash -LiteralPath "$out/$file").Hash.ToLowerInvariant())  $file"
}
[IO.File]::WriteAllText("$out/SHA256SUMS.txt", ($sums -join "`n") + "`n")
