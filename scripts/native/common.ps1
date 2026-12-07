# Shared by start.ps1, stop.ps1 and status.ps1 (dot-sourced). Paths, the service list and helpers.

$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Backend = Join-Path $Repo 'backend'
$Tools = Join-Path $Repo '.tools'
$Logs = Join-Path $Tools 'logs'
$RunDir = Join-Path $Tools 'run'
$Data = Join-Path $Tools 'data'
$Python = Join-Path $Backend '.venv\Scripts\python.exe'

# Start order. Stop goes the other way. Ports are what status.ps1 and start.ps1 check.
$Services = @(
    @{ Name = 'redis';    Ports = @(6379);       What = 'Redis: cache, websockets, Celery' },
    @{ Name = 's3';       Ports = @(9000);       What = 'Versity S3 Gateway: buckets vs-source, vs-media' },
    @{ Name = 'api';      Ports = @(8000);       What = 'Django API + websockets + license (uvicorn)' },
    @{ Name = 'runner';   Ports = @(8095);       What = 'Live transcoder runner (workers.live runner)' },
    @{ Name = 'mediamtx'; Ports = @(1935, 9997); What = 'MediaMTX live ingest (RTMP 1935, SRT 8890/udp)' },
    @{ Name = 'worker';   Ports = @();           What = 'Celery worker (default, media, packaging, captions)' },
    @{ Name = 'beat';     Ports = @();           What = 'Celery beat (health polls, flushes, cleanup)' }
)

function Get-PidFile([string]$Name) { Join-Path $RunDir "$Name.pid" }

function Get-ServiceProcess([string]$Name) {
    $file = Get-PidFile $Name
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    $id = [int](Get-Content -LiteralPath $file -Raw)
    $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($null -eq $proc) { return $null }
    # A recycled PID belongs to some other program: only trust it if it started after the file.
    if ($proc.StartTime -gt (Get-Item -LiteralPath $file).LastWriteTime.AddSeconds(5)) { return $null }
    return $proc
}

function Test-Port([int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync('127.0.0.1', $Port)
        return ($task.Wait(500) -and $client.Connected)
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}
