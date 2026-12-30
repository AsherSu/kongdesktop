#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$native = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ("kongdesktop-local-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
try {
    $tools = Join-Path $testRoot 'native-rebuild\tools'
    $build = Join-Path $testRoot 'build-artifacts\native-rebuild\release'
    New-Item -ItemType Directory -Force -Path $tools, $build | Out-Null
    Copy-Item -LiteralPath (Join-Path $native 'tools\restart-local.ps1') -Destination $tools
    $exe = Join-Path $build 'KongdesktopShell.exe'
    [IO.File]::WriteAllText($exe, 'test')
    $sessionId = (Get-Process -Id $PID).SessionId
    $global:KongdesktopLocalTestShells = @()
    $global:KongdesktopTestLaunch = $null
    function Get-CimInstance {
        param($ClassName, $Filter)
        return $global:KongdesktopLocalTestShells
    }
    function Get-Process {
        param([int]$Id)
        if ($Id -eq $PID) { return Microsoft.PowerShell.Management\Get-Process -Id $Id }
        if ($Id -eq 456) { return $global:KongdesktopTestProcess }
        throw "Unexpected process ID: $Id"
    }
    function Start-Process {
        param($FilePath, $WorkingDirectory, [switch]$PassThru)
        if (!$global:KongdesktopAllowLaunch) { throw 'Unexpected client launch.' }
        $global:KongdesktopTestLaunch = $FilePath
        $started = [pscustomobject]@{ Id = 789; Responding = $true }
        $started | Add-Member ScriptMethod WaitForExit { param($Milliseconds) return $false }
        $started | Add-Member ScriptMethod Refresh {}
        return $started
    }
    function Expect-RestartError([string]$message) {
        $caught = $false
        try { & (Join-Path $tools 'restart-local.ps1') -Configuration Release }
        catch {
            if ($_.Exception.Message -notlike "*$message*") { throw }
            $caught = $true
        }
        if (!$caught) { throw "Expected restart error: $message" }
    }
    $global:KongdesktopLocalTestShells = @([pscustomobject]@{
            ProcessId = 123; SessionId = $sessionId; ExecutablePath = (Join-Path $testRoot 'other\KongdesktopShell.exe')
        })
    Expect-RestartError 'Another Kongdesktop instance'
    $global:KongdesktopLocalTestShells = @(
        [pscustomobject]@{ ProcessId = 123; SessionId = $sessionId; ExecutablePath = $exe },
        [pscustomobject]@{ ProcessId = 124; SessionId = $sessionId; ExecutablePath = $exe }
    )
    Expect-RestartError 'More than one selected client instance'

    Add-Type -TypeDefinition @'
using System;
public static class KongdesktopRestartWindow {
    public static bool Missing;
    public static int Posts;
    public static IntPtr FindWindow(string className, string windowName) { return Missing ? IntPtr.Zero : new IntPtr(1); }
    public static uint GetWindowThreadProcessId(IntPtr window, out uint process) { process = 456; return 1; }
    public static bool PostThreadMessage(uint thread, uint message, UIntPtr wparam, IntPtr lparam) { Posts++; return true; }
}
'@
    $global:KongdesktopTestProcess = [pscustomobject]@{
        Id = 456; Handle = [IntPtr]::Zero; HasExited = $false; Path = $exe; SessionId = $sessionId
    }
    $global:KongdesktopTestProcess | Add-Member ScriptMethod WaitForExit {
        param($Milliseconds)
        $this.HasExited = $true
        return $true
    }
    $global:KongdesktopLocalTestShells = @([pscustomobject]@{
            ProcessId = 456; SessionId = $sessionId; ExecutablePath = $exe
        })
    [KongdesktopRestartWindow]::Missing = $true
    Expect-RestartError 'no tray window'
    [KongdesktopRestartWindow]::Missing = $false
    $global:KongdesktopAllowLaunch = $true
    & (Join-Path $tools 'restart-local.ps1') -Configuration Release
    if ([KongdesktopRestartWindow]::Posts -ne 1 -or $global:KongdesktopTestLaunch -ne $exe) {
        throw 'Restart did not request exit and launch the selected client.'
    }

    $stage = Join-Path $testRoot 'stage'
    $badArchive = Join-Path $testRoot 'bad.zip'
    [IO.File]::WriteAllText($badArchive, 'not a trusted archive')
    $caught = $false
    try {
        & (Join-Path $PSScriptRoot 'verify-release-payload.ps1') -Stage $stage -Installer 'unused' `
            -Portable 'unused' -Bootstrapper 'unused' -ShutdownHelper 'unused' -UnpackerArchive $badArchive
    }
    catch {
        if ($_.Exception.Message -notlike '*Unexpected innounp archive*') { throw }
        $caught = $true
    }
    if (!$caught) { throw 'An untrusted unpacker archive was accepted.' }
    Write-Host 'PASS: restart rejects conflicting instances and cached unpacker verification rejects mismatches.'
}
finally {
    Remove-Variable -Name KongdesktopLocalTestShells, KongdesktopTestProcess, KongdesktopAllowLaunch, KongdesktopTestLaunch -Scope Global -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $testRoot -Recurse -Force
}
