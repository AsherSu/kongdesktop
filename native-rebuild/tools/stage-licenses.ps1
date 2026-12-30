# Shared by the release and local acceptance packages. UI, WebView2 and
# taskbar notices travel with their respective build outputs.
[CmdletBinding()]
param(
    [Parameter(Mandatory, ParameterSetName = 'Check')][switch]$CheckInputsOnly,
    [Parameter(Mandatory, ParameterSetName = 'Copy')][string]$Stage
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$files = [ordered]@{
    'LICENSE'                                         = 'LICENSE'
    'THIRD-PARTY.md'                                  = 'THIRD-PARTY.md'
    'WidgetUI-LICENSE.txt'                            = 'native-rebuild/platform/windows/widget_ui/LICENSE'
    'WidgetUI-SOURCES.md'                             = 'native-rebuild/platform/windows/widget_ui/SOURCES.md'
    'licenses/THIRD-PARTY-NOTICES.txt'                = 'kong-render/THIRD-PARTY-NOTICES.txt'
    'licenses/weaver/LICENSE'                         = 'kong-plugin-sdk/vendor/weaver/LICENSE'
    'licenses/weaver/README.md'                       = 'kong-plugin-sdk/vendor/weaver/README.md'
    'licenses/music-online/ONLINE_PROVENANCE.md'      = 'native-rebuild/platform/windows/music_providers/ONLINE_PROVENANCE.md'
    'licenses/music-online/FOLIA-PLAYBACK-SOURCES.md' = 'native-rebuild/platform/windows/music_providers/FOLIA-PLAYBACK-SOURCES.md'
    'licenses/music-online/NETEASE-API-LICENSE.txt'   = 'native-rebuild/platform/windows/music_providers/NETEASE-API-LICENSE.txt'
    'licenses/music-online/Folia-AGPL-3.0.txt'        = 'native-rebuild/ui/music-visualizers/vendor/licenses/Folia-AGPL-3.0.txt'
    'licenses/music-online/Folia-NOTICE.md'           = 'native-rebuild/ui/music-visualizers/vendor/licenses/Folia-NOTICE.md'
    'licenses/music-online/miniz-LICENSE.txt'         = 'native-rebuild/vendor/miniz/LICENSE'
    'licenses/music-online/miniz-SOURCES.md'          = 'native-rebuild/vendor/miniz/SOURCES.md'
}
foreach ($name in 'Copyright', 'LICENSE.GPL', 'LICENSE.LGPL') {
    $files["licenses/wallpaper-runtime/$name"] = "native-rebuild/vendor/wallpaper-runtime/$name"
}
foreach ($name in 'clock-fonts-OFL.txt', 'mpv-client-ISC.txt',
    'dr-flac-LICENSE.txt', 'dr-flac-SOURCES.md',
    'lunar-javascript-LICENSE.txt', 'lunar-javascript-SOURCES.md',
    'nlohmann-json-LICENSE.txt', 'nlohmann-json-SOURCES.md',
    'opencc-data-LICENSE.txt', 'opencc-data-SOURCES.md',
    'opencc-js-LICENSE.txt', 'opencc-js-THIRD_PARTY_LICENSES.md') {
    $files["licenses/$name"] = "native-rebuild/licenses/$name"
}

foreach ($relative in $files.Values) {
    $file = Get-Item -LiteralPath (Join-Path $root $relative) -ErrorAction SilentlyContinue
    if (!$file -or $file.PSIsContainer -or !$file.Length) {
        throw "Missing or empty license input: $relative"
    }
}
if ($CheckInputsOnly) { return }
foreach ($entry in $files.GetEnumerator()) {
    $destination = Join-Path $Stage $entry.Key
    New-Item -ItemType Directory -Force -Path (Split-Path $destination -Parent) | Out-Null
    Copy-Item -LiteralPath (Join-Path $root $entry.Value) -Destination $destination
}
