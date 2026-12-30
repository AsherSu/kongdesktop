#Requires -Version 7.0

$ErrorActionPreference = 'Stop'
$sdk = $PSScriptRoot
$root = Split-Path $sdk -Parent
$temporary = Join-Path $root ('build-artifacts\sdk-package-test-' + [guid]::NewGuid().ToString('N'))
$binaries = Join-Path $temporary 'bin'
New-Item -ItemType Directory -Force -Path $binaries | Out-Null

function Assert-True {
    param([bool]$Value, [string]$Message)
    if (!$Value) { throw $Message }
}

try {
    $tools = @('KongPluginHost.exe', 'KongGpuCompiler.exe', 'KongPluginPreview.exe', 'KongPluginBenchmark.exe')
    foreach ($tool in $tools) {
        [IO.File]::WriteAllBytes((Join-Path $binaries $tool), [Text.Encoding]::ASCII.GetBytes($tool))
    }

    & (Join-Path $sdk 'build-sdk-package.ps1') `
        -HostPath (Join-Path $binaries 'KongPluginHost.exe') `
        -OutDir $temporary

    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = Join-Path $temporary "KongdesktopWidgetSDK-1.0.0.zip"
    Assert-True (Test-Path -LiteralPath $zip -PathType Leaf) 'SDK archive was not created'
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $names = @($archive.Entries | ForEach-Object { $_.FullName })
        foreach ($path in @(
            'src/index.js',
            'src/compile.mjs',
            'GUIDE.md',
            'examples/pulse/widget.tsx'
        )) {
            Assert-True ($names -contains "KongdesktopWidgetSDK-1.0.0/$path") "Missing $path"
        }
        foreach ($path in @('sdk.js', 'widget.d.ts', 'V2.md')) {
            Assert-True ($names -notcontains "KongdesktopWidgetSDK-1.0.0/$path") "Unexpected $path"
        }

        Assert-True ($names -contains 'KongdesktopWidgetSDK-1.0.0/kong-skills/kong-design-router/SKILL.md') `
            'Missing design router skill'
        Assert-True ($names -contains 'KongdesktopWidgetSDK-1.0.0/kong-widget/SKILL.md') `
            'Missing compatibility widget skill'
        Assert-True (-not ($names | Where-Object { $_ -match '/third-party/local/' })) `
            'Local-only skills must not be shipped'

        foreach ($tool in $tools) {
            $entry = $archive.GetEntry("KongdesktopWidgetSDK-1.0.0/$tool")
            Assert-True ($null -ne $entry) "Missing $tool"
            $expected = [Text.Encoding]::ASCII.GetBytes($tool)
            $actual = [byte[]]::new($entry.Length)
            $stream = $entry.Open()
            try {
                $read = $stream.Read($actual, 0, $actual.Length)
                Assert-True ($read -eq $actual.Length) "Truncated $tool"
            } finally {
                $stream.Dispose()
            }
            Assert-True ([Convert]::ToHexString($expected) -eq [Convert]::ToHexString($actual)) "Binary mismatch: $tool"
        }
    } finally {
        $archive.Dispose()
    }
    Write-Output 'PASS: standalone SDK archive contents and native binaries'
} finally {
    $safePrefix = [IO.Path]::GetFullPath((Join-Path $root 'build-artifacts')).TrimEnd('\') + '\'
    $resolvedTemporary = [IO.Path]::GetFullPath($temporary)
    if (!$resolvedTemporary.StartsWith($safePrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Invalid test cleanup path'
    }
    if (Test-Path -LiteralPath $temporary) {
        Remove-Item -LiteralPath $temporary -Recurse -Force
    }
}
