<#
.SYNOPSIS
  Stop the native stack that start.ps1 started (by PID file, with each process's children).

    powershell -ExecutionPolicy Bypass -File scripts\native\stop.ps1

  Only processes recorded in .tools\run\*.pid are stopped, together with the processes they
  started (FFmpeg encodes, live transcoders). Nothing else is touched.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$order = $Services | ForEach-Object { $_.Name }
[array]::Reverse($order)
foreach ($name in $order) {
    $file = Get-PidFile $name
    $proc = Get-ServiceProcess $name
    if ($null -eq $proc) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
        Write-Host ("[--  ] {0,-9} not running" -f $name)
        continue
    }
    # /T takes the process tree: Celery's FFmpeg children, the runner's transcoders.
    & taskkill.exe /PID $proc.Id /T /F 2>&1 | Out-Null
    try { $proc.WaitForExit(10000) | Out-Null } catch { }
    Remove-Item -LiteralPath $file -Force
    Write-Host ("[stop] {0,-9} pid {1}" -f $name, $proc.Id)
}
$beatPid = Join-Path $RunDir 'celerybeat.internal.pid'
if (Test-Path -LiteralPath $beatPid) { Remove-Item -LiteralPath $beatPid -Force }
