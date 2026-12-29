<#
.SYNOPSIS
  Show which parts of the native stack are running, and whether their ports answer.

    powershell -ExecutionPolicy Bypass -File scripts\native\status.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$down = 0
foreach ($svc in $Services) {
    $proc = Get-ServiceProcess $svc.Name
    $ports = @($svc.Ports | ForEach-Object { if (Test-Port $_) { "$_ open" } else { "$_ CLOSED" } })
    if ($null -eq $proc) {
        $state = 'stopped'
        $down++
    } elseif ($ports -match 'CLOSED') {
        $state = 'starting?'
        $down++
    } else {
        $state = 'running'
    }
    $pidText = if ($proc) { "pid $($proc.Id)" } else { '' }
    Write-Host ("{0,-10} {1,-9} {2,-10} {3,-22} {4}" -f $svc.Name, $state, $pidText, ($ports -join ', '), $svc.What)
}

try {
    $health = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$ApiPort/readyz"
    Write-Host "`nAPI /readyz: $($health.StatusCode) $($health.Content)"
} catch {
    Write-Host "`nAPI /readyz: $($_.Exception.Message)"
}
Write-Host "Logs: $Logs"
if ($down -gt 0) { exit 1 }
