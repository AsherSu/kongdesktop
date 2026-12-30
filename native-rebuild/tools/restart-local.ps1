#Requires -Version 7.0
param(
    [Parameter(Mandatory)]
    [ValidateSet('Debug', 'Release')]
    [string]$Configuration
)

$ErrorActionPreference = 'Stop'
$native = Split-Path $PSScriptRoot -Parent
$root = Split-Path $native -Parent
$directory = Join-Path $root "build-artifacts\native-rebuild\$($Configuration.ToLowerInvariant())"
$executable = Join-Path $directory 'KongdesktopShell.exe'
if (!(Test-Path -LiteralPath $executable -PathType Leaf)) { throw "Build the selected client first: $executable" }
$executable = (Resolve-Path -LiteralPath $executable).Path
$session = (Get-Process -Id $PID).SessionId
$shells = @(Get-CimInstance Win32_Process -Filter "Name='KongdesktopShell.exe'" |
        Where-Object { $_.SessionId -eq $session })
foreach ($shell in $shells) {
    if (!$shell.ExecutablePath) { throw "Cannot determine the executable path for PID $($shell.ProcessId)." }
    if ($shell.ExecutablePath -ine $executable) {
        throw "Another Kongdesktop instance is running from $($shell.ExecutablePath). Close it before starting $Configuration."
    }
}
if ($shells.Count -gt 1) { throw 'More than one selected client instance is running; refusing to restart.' }

if ($shells.Count -eq 1) {
    if (!('KongdesktopRestartWindow' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KongdesktopRestartWindow {
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr FindWindow(string className, string windowName);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool PostThreadMessage(uint thread, uint message, UIntPtr wparam, IntPtr lparam);
}
'@
    }
    $process = Get-Process -Id $shells[0].ProcessId -ErrorAction Stop
    $null = $process.Handle
    if ($process.Path -ine $executable -or $process.SessionId -ne $session) {
        throw 'The selected process changed before it could be stopped.'
    }
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    while (!$process.HasExited -and $deadline.Elapsed.TotalSeconds -lt 8) {
        $window = [KongdesktopRestartWindow]::FindWindow('KongdesktopNativeApplicationTray', $null)
        if ($window -eq [IntPtr]::Zero) { throw 'The selected client has no tray window; it was not stopped.' }
        [uint32]$owner = 0
        $thread = [KongdesktopRestartWindow]::GetWindowThreadProcessId($window, [ref]$owner)
        if (!$thread -or $owner -ne $process.Id) { throw 'The tray window no longer belongs to the selected client.' }
        if (![KongdesktopRestartWindow]::PostThreadMessage($thread, 0x0012, [UIntPtr]::Zero, [IntPtr]::Zero)) {
            throw 'Could not request the selected client to exit.'
        }
        $null = $process.WaitForExit(200)
    }
    if (!$process.HasExited) { throw 'The selected client did not exit within 8 seconds; it was not forcibly stopped.' }
}

$started = Start-Process -FilePath $executable -WorkingDirectory $directory -PassThru
if ($started.WaitForExit(3000)) { throw "The selected client exited during startup (exit code $($started.ExitCode))." }
$started.Refresh()
if (!$started.Responding) { throw "The selected client is not responding (PID $($started.Id))." }
Write-Host "Started $Configuration client: $executable (PID $($started.Id))"
