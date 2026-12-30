#Requires -Version 7.0
param(
    [Parameter(Mandatory)][string]$Stage,
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Portable,
    [Parameter(Mandatory)][string]$Bootstrapper,
    [Parameter(Mandatory)][string]$ShutdownHelper,
    [string]$UnpackerArchive = ''
)
$ErrorActionPreference = 'Stop'
$verify = Join-Path (Split-Path $Stage -Parent) 'verify'
New-Item -ItemType Directory -Path $verify | Out-Null

# Inno Setup 6.7 unpacker, pinned to the archive in the upstream repository.
$url = 'https://raw.githubusercontent.com/jrathlev/InnoUnpacker-Windows-GUI/07ee3b1a05a26fa27a0efe110fe78dfa72c06c71/innounp-2/bin/innounp-267.zip'
if ($UnpackerArchive) {
    Copy-Item -LiteralPath $UnpackerArchive -Destination "$verify/innounp.zip"
} else {
    Invoke-WebRequest -Uri $url -OutFile "$verify/innounp.zip" -MaximumRetryCount 3
}
if ((Get-FileHash "$verify/innounp.zip").Hash -ne 'AC1D98BBA6588072ADE06163781938DF274F444BEC7318069668608D1E5FAAE8') {
    throw 'Unexpected innounp archive.'
}
Expand-Archive -LiteralPath "$verify/innounp.zip" -DestinationPath "$verify/tools"
& "$verify/tools/innounp.exe" -x -q -b "-d$verify\setup" $Installer > "$verify/extract.log"
if ($LASTEXITCODE) {
    Get-Content "$verify/extract.log" -Tail 20
    throw 'Failed to unpack Inno Setup installer.'
}
foreach ($file in $ShutdownHelper, $Bootstrapper) {
    $name = Split-Path $file -Leaf
    if ((Get-FileHash $file).Hash -ne (Get-FileHash "$verify/setup/{tmp}/$name").Hash) {
        throw "Installer prerequisite mismatch: $name"
    }
}
[IO.Compression.ZipFile]::ExtractToDirectory($Portable, "$verify/portable")
$expected = @{}
foreach ($file in Get-ChildItem -LiteralPath $Stage -File -Recurse -Force) {
    $relative = [IO.Path]::GetRelativePath($Stage, $file.FullName)
    $expected[$relative] = (Get-FileHash -LiteralPath $file.FullName).Hash
}
foreach ($file in 'wallpaper-runtime\mpv.exe', 'wallpaper-runtime\d3dcompiler_43.dll',
        'wallpaper-runtime\kongdesktop-mpv-stream.dll', 'notification-identity\AppxManifest.xml',
        'Assets\StoreLogo.png', 'KongdesktopShell.exe', 'KongPluginHost.exe', 'KongGpuCompiler.exe', 'ui\index.html', 'ui-recovery\index.html') {
    if (!$expected.ContainsKey($file)) { throw "Missing required release file: $file" }
}
foreach ($app in "$verify/setup/{app}", "$verify/portable/$(Split-Path $Stage -Leaf)") {
    if (@(Get-ChildItem -LiteralPath $app -File -Recurse -Force).Count -ne $expected.Count) {
        throw "Unexpected release file count: $app"
    }
    foreach ($relative in $expected.Keys) {
        if ((Get-FileHash -LiteralPath "$app/$relative").Hash -ne $expected[$relative]) {
            throw "Payload mismatch: $app/$relative"
        }
    }
    # Render a synthetic video frame without a display, network, or developer PATH.
    $info = [Diagnostics.ProcessStartInfo]::new("$app/wallpaper-runtime/mpv.exe")
    $info.WorkingDirectory = "$app/wallpaper-runtime"
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.Environment['PATH'] = "$env:SystemRoot\System32;$env:SystemRoot"
    $info.Arguments = '--no-config --load-scripts=no --script=kongdesktop-mpv-stream.dll --vo=null --no-audio --frames=1 --msg-level=all=error av://lavfi:testsrc=size=64x64:rate=1'
    # mpv can report a C plugin load failure on stdout and still exit with code 0.
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $process = [Diagnostics.Process]::Start($info)
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit(20000)) {
            $process.Kill()
            throw "mpv playback timed out: $app"
        }
        $details = $output.GetAwaiter().GetResult() + $errors.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0 -or $details.Trim()) { throw "mpv playback failed in $app ($details)" }
    } finally { $process.Dispose() }
    Write-Host "Verified $($expected.Count) files and mpv playback in $app"
}
