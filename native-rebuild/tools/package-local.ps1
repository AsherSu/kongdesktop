#Requires -Version 7.0
param(
    [Parameter(Mandatory)]
    [ValidateSet('Debug', 'Release')]
    [string]$Configuration
)

$ErrorActionPreference = 'Stop'
$native = Split-Path $PSScriptRoot -Parent
$root = Split-Path $native -Parent
$sdkModules = Join-Path $root 'kong-plugin-sdk\node_modules\typescript'
if (!(Test-Path -LiteralPath $sdkModules -PathType Container)) {
    throw 'SDK dependencies are missing. Run npm ci --prefix kong-plugin-sdk from the repository root.'
}

if (!(Get-Command cl.exe -ErrorAction SilentlyContinue) -or $env:VSCMD_ARG_TGT_ARCH -ne 'x64') {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (!(Test-Path -LiteralPath $vswhere -PathType Leaf)) { throw 'Visual Studio Installer vswhere.exe was not found.' }
    $installation = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if ($LASTEXITCODE -ne 0 -or !$installation) { throw 'Visual Studio x64 C++ build tools were not found.' }
    $vcvars = Join-Path $installation 'VC\Auxiliary\Build\vcvars64.bat'
    if (!(Test-Path -LiteralPath $vcvars -PathType Leaf)) { throw "Missing $vcvars" }
    $environment = & $env:ComSpec /d /c "call `"$vcvars`" >nul && set"
    if ($LASTEXITCODE -ne 0) { throw 'Failed to initialize the MSVC x64 environment.' }
    foreach ($line in $environment) {
        if ($line -match '^([^=]+)=(.*)$') {
            [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
        }
    }
}
foreach ($tool in 'cl.exe', 'cmake.exe', 'ninja.exe', 'cargo.exe', 'node.exe', 'python.exe', 'git.exe') {
    if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Required tool not found: $tool" }
}
$ninja = (Get-Command ninja.exe).Source
$powerShell = (Get-Process -Id $PID).Path
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$commit = & git -C $root rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Unable to identify the source commit.' }
$dirty = @(& git -C $root status --porcelain)
if ($LASTEXITCODE -ne 0) { throw 'Unable to inspect the source working tree.' }
if ($dirty.Count) { Write-Warning 'This local package contains uncommitted changes and is not an official release.' }

& (Join-Path $PSScriptRoot 'package-release.ps1') -CheckInputsOnly
$preset = "windows-$($Configuration.ToLowerInvariant())"
$targets = @('KongdesktopShell', 'KongdesktopLauncher', 'KongdesktopIconHost',
    'KongdesktopSetupShutdown', 'kongdesktop-ui-integrity-test', 'kongdesktop-taskbar-payload-test')
if ($Configuration -eq 'Release') { $targets += 'kongdesktop-widget-sdk' }

Push-Location $native
try {
    & cmake --preset $preset -DCMAKE_CXX_COMPILER=cl "-DCMAKE_MAKE_PROGRAM:FILEPATH=$ninja" `
        "-DKONGDESKTOP_POWERSHELL:FILEPATH=$powerShell" "-DKONGDESKTOP_MINIMIZE_POWERSHELL:FILEPATH=$powerShell" `
        -DKONGDESKTOP_NOTIFICATION_IDENTITY=ON
    if ($LASTEXITCODE -ne 0) { throw 'CMake configuration failed.' }
    & cmake --build --preset $preset --parallel 4 --target @targets
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    & ctest --preset $preset --no-tests=error -R '^kongdesktop-(ui-integrity|taskbar-payload|taskbar-pinned-payload)-test$'
    if ($LASTEXITCODE -ne 0) { throw 'Release payload tests failed.' }
    & (Join-Path $native 'tests\scripts\webview-runtime-packaging-test.ps1')
    & (Join-Path $native 'tests\scripts\wallpaper-runtime-packaging-test.ps1')
    & (Get-Process -Id $PID).Path -NoProfile -File (Join-Path $native 'tests\scripts\code-signing-packaging-test.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Code signing packaging tests failed.' }
}
finally {
    Pop-Location
}

$parent = Join-Path $root 'build-artifacts\local-packages'
New-Item -ItemType Directory -Force -Path $parent | Out-Null
$work = Join-Path $parent ("{0}-{1}-{2}" -f $Configuration.ToLowerInvariant(),
    (Get-Date -Format 'yyyyMMdd-HHmmss'), [guid]::NewGuid().ToString('N'))
$arguments = @{ WorkDirectory = $work; DebugPortable = ($Configuration -eq 'Debug') }
$cachedUnpacker = Join-Path $root 'build-artifacts\github-release\verify\innounp.zip'
if ($Configuration -eq 'Release' -and (Test-Path -LiteralPath $cachedUnpacker -PathType Leaf)) {
    $arguments.UnpackerArchive = $cachedUnpacker
}
$cachedBootstrapper = Join-Path $root 'build-artifacts\github-release\MicrosoftEdgeWebView2Setup.exe'
if ($Configuration -eq 'Release' -and (Test-Path -LiteralPath $cachedBootstrapper -PathType Leaf)) {
    $arguments.BootstrapperFile = $cachedBootstrapper
}
& (Join-Path $PSScriptRoot 'package-release.ps1') @arguments
$description = if ($dirty.Count) { "$commit + uncommitted working-tree changes" } else { $commit }
[IO.File]::WriteAllText((Join-Path $work 'source.txt'), "Configuration: $Configuration`nSource: $description`nLocal unsigned package; not published.`n")
Write-Host "Local package output: $(Join-Path $work 'assets')"
