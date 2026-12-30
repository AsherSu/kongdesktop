#Requires -Version 7.0
param(
    [string]$HostPath,
    [string]$OutDir
)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$sdk = $PSScriptRoot
$root = Split-Path $sdk -Parent
$cmake = Join-Path $root 'native-rebuild\CMakeLists.txt'
$cmakeText = [IO.File]::ReadAllText($cmake)
if ($cmakeText -notmatch 'project\(Kongdesktop VERSION (\d+\.\d+\.\d+)') {
    throw "Unable to determine the Kongdesktop version from $cmake"
}
$version = $Matches[1]
$name = "KongdesktopWidgetSDK-$version"
$hostName = 'KongPluginHost.exe'
$tools = @($hostName, 'KongGpuCompiler.exe', 'KongPluginPreview.exe', 'KongPluginBenchmark.exe')

if (!$HostPath) {
    $hostDirectory = if ($env:KONG_WIDGET_BIN) {
        $env:KONG_WIDGET_BIN
    } else {
        Join-Path $root 'build-artifacts\native-rebuild\release'
    }
    $HostPath = Join-Path $hostDirectory $hostName
}
$HostPath = [IO.Path]::GetFullPath($HostPath)
if ([IO.Path]::GetFileName($HostPath) -ine $hostName) {
    throw "-HostPath must point to $hostName"
}
$hostDirectory = Split-Path $HostPath -Parent
foreach ($tool in $tools) {
    $path = Join-Path $hostDirectory $tool
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Missing $path. Build the kongdesktop-widget-sdk target."
    }
}

$dist = if ($OutDir) {
    [IO.Path]::GetFullPath($OutDir)
} else {
    Join-Path $root 'dist'
}
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$output = Join-Path $dist "$name.zip"
$temporary = Join-Path $dist ("." + [guid]::NewGuid().ToString('N'))
$package = Join-Path $temporary "$name.zip"
New-Item -ItemType Directory -Force -Path $temporary | Out-Null

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression.ZipFile

function Get-FileSha256 {
    param([string]$Path)
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = [IO.File]::OpenRead($Path)
        try {
            $bytes = $hash.ComputeHash($stream)
            return [Convert]::ToHexString($bytes).ToLowerInvariant()
        } finally {
            $stream.Dispose()
        }
    } finally {
        $hash.Dispose()
    }
}

function Get-ZipEntrySha256 {
    param([IO.Compression.ZipArchive]$Archive, [string]$EntryName)
    $entry = $Archive.GetEntry($EntryName)
    if (!$entry) { throw "Missing SDK archive entry: $EntryName" }
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = $entry.Open()
        try {
            $bytes = $hash.ComputeHash($stream)
            return [Convert]::ToHexString($bytes).ToLowerInvariant()
        } finally {
            $stream.Dispose()
        }
    } finally {
        $hash.Dispose()
    }
}

try {
    $archive = [IO.Compression.ZipFile]::Open($package, [IO.Compression.ZipArchiveMode]::Create)
    try {
        $rootFiles = @(
            'cli.mjs',
            'mcp.mjs',
            'GUIDE.md',
            'README.md',
            'README-SDK.md',
            'package.json',
            'package-lock.json',
            'THIRD-PARTY-NOTICES.txt'
        )
        foreach ($fileName in $rootFiles) {
            $source = Join-Path $sdk $fileName
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $source,
                "$name/$fileName",
                [IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }

        foreach ($folder in @('schema', 'src', 'vendor', 'examples', 'tools')) {
            $sourceDirectory = Join-Path $sdk $folder
            Get-ChildItem -LiteralPath $sourceDirectory -Recurse -File | ForEach-Object {
                $relative = $_.FullName.Substring($sdk.Length).TrimStart('\', '/').Replace('\', '/')
                if ($relative -match '(^|/)node_modules(/|$)' -or
                    $_.Name -match '\.test\.mjs$' -or $_.Name -match '\.test\.js$') {
                    return
                }
                $entryName = "$name/$relative"
                [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                    $archive,
                    $_.FullName,
                    $entryName,
                    [IO.Compression.CompressionLevel]::Optimal
                ) | Out-Null
            }
        }

        $skills = Join-Path $root 'kong-skills'
        Get-ChildItem -LiteralPath $skills -Recurse -File | ForEach-Object {
            $relative = $_.FullName.Substring($root.Length).TrimStart('\', '/').Replace('\', '/')
            $parts = $relative.Replace('\', '/').Split('/')
            if ($parts -contains 'local' -and $parts[0] -eq 'kong-skills' -and $parts[1] -eq 'third-party') {
                return
            }
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $_.FullName,
                "$name/$relative",
                [IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }

        $widgetSkill = Join-Path $skills 'kong-widget\SKILL.md'
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive,
            $widgetSkill,
            "$name/kong-widget/SKILL.md",
            [IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
        $renderNotice = Join-Path $root 'kong-render\THIRD-PARTY-NOTICES.txt'
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive,
            $renderNotice,
            "$name/KongPluginHost-THIRD-PARTY-NOTICES.txt",
            [IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
        foreach ($tool in $tools) {
            $source = Join-Path $hostDirectory $tool
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $source,
                "$name/$tool",
                [IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    } finally {
        $archive.Dispose()
    }

    $verify = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        foreach ($entry in $verify.Entries) {
            $stream = $entry.Open()
            try {
                $stream.CopyTo([IO.Stream]::Null)
            } finally {
                $stream.Dispose()
            }
        }
        foreach ($tool in $tools) {
            $source = Join-Path $hostDirectory $tool
            $sourceHash = Get-FileSha256 $source
            $entryHash = Get-ZipEntrySha256 $verify "$name/$tool"
            if ($sourceHash -ne $entryHash) {
                throw "SDK archive binary mismatch: $tool"
            }
        }
    } finally {
        $verify.Dispose()
    }

    Move-Item -LiteralPath $package -Destination $output -Force
    $size = (Get-Item -LiteralPath $output).Length
    Write-Output "$output $size"
} finally {
    if (Test-Path -LiteralPath $temporary) {
        Remove-Item -LiteralPath $temporary -Recurse -Force
    }
}
