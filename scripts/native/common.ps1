# Shared by start.ps1, stop.ps1 and status.ps1 (dot-sourced). Paths, the service list and helpers.

$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Backend = Join-Path $Repo 'backend'
$Tools = Join-Path $Repo '.tools'
$Logs = Join-Path $Tools 'logs'
$RunDir = Join-Path $Tools 'run'
$Data = Join-Path $Tools 'data'
$Python = Join-Path $Backend '.venv\Scripts\python.exe'
$Frontend = Join-Path $Repo 'frontend'

# Vaultstream's own ports, away from the usual 3000/5173/5174/8000, so the stack runs beside other
# projects on this machine. Override with VS_API_PORT, VS_DASHBOARD_PORT, VS_PLAYER_PORT,
# VS_SITE_PORT and VS_DOCS_PORT.
function Get-PortSetting([string]$Name, [int]$Default) {
    $value = [Environment]::GetEnvironmentVariable($Name)
    if ($value) { return [int]$value }
    return $Default
}
$ApiPort = Get-PortSetting 'VS_API_PORT' 8010
$DashboardPort = Get-PortSetting 'VS_DASHBOARD_PORT' 5183
$PlayerPort = Get-PortSetting 'VS_PLAYER_PORT' 5184
$SitePort = Get-PortSetting 'VS_SITE_PORT' 3010
$DocsPort = Get-PortSetting 'VS_DOCS_PORT' 3011
$ApiUrl = "http://localhost:$ApiPort"
$DashboardUrl = "http://localhost:$DashboardPort/app/"
$PlayerUrl = "http://localhost:$PlayerPort"
$SiteUrl = "http://localhost:$SitePort"
$DocsUrl = "http://localhost:$DocsPort/"

# Start order. Stop goes the other way. Ports are what status.ps1 and start.ps1 check.
$Services = @(
    @{ Name = 'redis';     Ports = @(6379);           What = 'Redis: cache, websockets, Celery' },
    @{ Name = 's3';        Ports = @(9000);           What = 'Versity S3 Gateway: buckets vs-source, vs-media' },
    @{ Name = 'api';       Ports = @($ApiPort);       What = "Django API + websockets + license: $ApiUrl" },
    @{ Name = 'runner';    Ports = @(8095);           What = 'Live transcoder runner (workers.live runner)' },
    @{ Name = 'mediamtx';  Ports = @(1935, 9997);     What = 'MediaMTX live ingest (RTMP 1935, SRT 8890/udp)' },
    @{ Name = 'worker';    Ports = @();               What = 'Celery worker (default, media, packaging, captions)' },
    @{ Name = 'beat';      Ports = @();               What = 'Celery beat (health polls, flushes, cleanup)' },
    @{ Name = 'dashboard'; Ports = @($DashboardPort); What = "Dashboard: $DashboardUrl"; Frontend = $true },
    @{ Name = 'player';    Ports = @($PlayerPort);    What = "Player: $PlayerUrl/v1/?demo=1"; Frontend = $true },
    @{ Name = 'site';      Ports = @($SitePort);      What = "Marketing site: $SiteUrl/"; Frontend = $true },
    @{ Name = 'docs';      Ports = @($DocsPort);      What = "Docs: $DocsUrl"; Frontend = $true }
)

# Addresses every process gets (Django, the Vite and Next dev servers, Docusaurus), so links,
# cross-origin rules and the live hook all point at the ports above. They override .env.
function Set-StackEnvironment {
    $dashboardOrigin = "http://localhost:$DashboardPort"
    $values = [ordered]@{
        API_URL                   = $ApiUrl
        DASHBOARD_URL             = $DashboardUrl.TrimEnd('/')
        PLAYER_URL                = $PlayerUrl
        SITE_URL                  = $SiteUrl
        LIVE_HOOK_URL             = "http://127.0.0.1:$ApiPort/internal/live"
        CSRF_TRUSTED_ORIGINS      = $dashboardOrigin
        CORS_ALLOWED_ORIGINS      = "$dashboardOrigin,$SiteUrl"
        VITE_API_BASE_URL         = $ApiUrl
        VITE_PLAYER_URL           = $PlayerUrl
        VITE_SITE_URL             = $SiteUrl
        VITE_DOCS_URL             = $DocsUrl
        NEXT_PUBLIC_SITE_URL      = $SiteUrl
        NEXT_PUBLIC_DASHBOARD_URL = $DashboardUrl
        NEXT_PUBLIC_API_URL       = $ApiUrl
        NEXT_PUBLIC_DOCS_URL      = $DocsUrl
        DOCS_URL                  = $DocsUrl.TrimEnd('/')
        DOCS_API_URL              = $ApiUrl
        DOCS_PLAYER_URL           = $PlayerUrl
    }
    foreach ($key in $values.Keys) { Set-Item -Path "Env:$key" -Value $values[$key] }
}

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
    # Both loopbacks: Vite and Docusaurus listen on "localhost", which Node may bind to ::1 only.
    foreach ($address in @('127.0.0.1', '::1')) {
        $family = if ($address -eq '::1') { 'InterNetworkV6' } else { 'InterNetwork' }
        $client = New-Object System.Net.Sockets.TcpClient ([System.Net.Sockets.AddressFamily]::$family)
        try {
            $task = $client.ConnectAsync($address, $Port)
            if ($task.Wait(500) -and $client.Connected) { return $true }
        } catch {
            # closed on this address; try the next
        } finally {
            $client.Dispose()
        }
    }
    return $false
}
