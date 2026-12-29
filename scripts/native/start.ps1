<#
.SYNOPSIS
  Start all of Vaultstream natively on Windows (no Docker), as background processes.

.DESCRIPTION
  Starts, in order: Redis, the S3 gateway (then creates the buckets and CORS rules), the API
  (after migrate), the live transcoder runner, MediaMTX (with a generated Windows config), a
  Celery worker, Celery beat, then the dashboard, player, site and docs dev servers. Logs go to
  .tools\logs\<name>.log (and .err.log), PIDs to .tools\run\<name>.pid. A service that is
  already running is left alone. Nothing survives a restart of Windows: run this again.
  Run scripts\native\setup.ps1 first. Stop with stop.ps1; check with status.ps1.

    powershell -ExecutionPolicy Bypass -File scripts\native\start.ps1
    powershell -ExecutionPolicy Bypass -File scripts\native\start.ps1 -NoFrontend

  Ports (see common.ps1): API 8010, dashboard 5183, player 5184, site 3010, docs 3011, chosen
  to stay clear of other projects on 3000/5173/5174/8000. Override with VS_API_PORT and friends.

  Settings: config.settings.native, overridable from the environment or the repo-root .env
  (for example LIVE_HOOK_SECRET, AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, WORKER_CONCURRENCY).
  Set NATIVE_BIND=0.0.0.0 to accept RTMP/SRT encoders from other machines (Windows will ask
  to allow MediaMTX through the firewall).
#>
[CmdletBinding()]
param(
    # Start only the backend services, not the dashboard, player, site and docs dev servers.
    [switch]$NoFrontend
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Set-StackEnvironment

# Run a native command in backend\ without PowerShell 5.1 turning its stderr into errors.
function Invoke-Native([scriptblock]$Command) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    Push-Location $Backend
    try { & $Command 2>&1 | ForEach-Object { "$_" } } finally {
        Pop-Location
        $ErrorActionPreference = $previous
    }
}

foreach ($exe in @('redis\redis-server.exe', 'versitygw\versitygw.exe', 'mediamtx\mediamtx.exe',
                   'ffmpeg\bin\ffmpeg.exe', 'shaka\packager.exe')) {
    if (-not (Test-Path -LiteralPath (Join-Path $Tools $exe))) {
        throw ".tools\$exe is missing: run scripts\native\setup.ps1 first"
    }
}
if (-not (Test-Path -LiteralPath $Python)) { throw "No backend venv at $Python" }
New-Item -ItemType Directory -Force -Path $Logs, $RunDir, $Data,
    (Join-Path $Data 'redis'), (Join-Path $Data 's3\root'), (Join-Path $Data 's3\meta'),
    (Join-Path $Data 'work') | Out-Null

# Every Python process (API, workers, MediaMTX's transcoders) reads the same settings.
$env:DJANGO_SETTINGS_MODULE = 'config.settings.native'
$env:PYTHONUTF8 = '1'
$env:PYTHONUNBUFFERED = '1'

# Values the non-Python services need, read from Django so .env and the environment apply.
# (Windows PowerShell 5.1 drops inner double quotes from native arguments: single quotes only.)
$read = "import json; from django.conf import settings as s; print(json.dumps({k: str(getattr(s, k)) for k in ('LIVE_HOOK_SECRET', 'LIVE_HOOK_URL', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_S3_ENDPOINT_URL', 'LIVE_RUNNER_ADDRESS')}))"
$json = Invoke-Native { & $Python manage.py shell -c $read } | Select-Object -Last 1
if ($LASTEXITCODE -ne 0) { throw 'could not read the Django settings' }
$cfg = $json | ConvertFrom-Json
if (-not $cfg.LIVE_HOOK_SECRET) { throw 'LIVE_HOOK_SECRET is empty' }
$bind = if ($env:NATIVE_BIND) { $env:NATIVE_BIND } else { '127.0.0.1' }

function Start-Service2 {
    param([string]$Name, [string]$File, [string[]]$Arguments, [string]$WorkDir = $Backend,
          [int[]]$WaitPorts = @(), [int]$TimeoutSeconds = 60)
    $running = Get-ServiceProcess $Name
    if ($null -ne $running) {
        Write-Host ("[up  ] {0,-9} already running (pid {1})" -f $Name, $running.Id)
        return
    }
    foreach ($port in $WaitPorts) {
        if (Test-Port $port) { throw "$Name`: port $port is already taken by another program" }
    }
    $out = Join-Path $Logs "$Name.log"
    $err = Join-Path $Logs "$Name.err.log"
    # cmd.exe does the redirection: Start-Process -Redirect* would let the service inherit this
    # script's own output handles, and whoever reads them (a pipe) would wait until it exits.
    foreach ($arg in $Arguments) {
        if ($arg -match '["&|<>^%]') { throw "$Name`: argument needs escaping for cmd.exe: $arg" }
    }
    $line = (@($File) + $Arguments | ForEach-Object { '"' + $_ + '"' }) -join ' '
    $proc = Start-Process -FilePath $env:ComSpec -WorkingDirectory $WorkDir -WindowStyle Hidden -PassThru `
        -ArgumentList "/d /s /c `"$line > `"$out`" 2> `"$err`"`""
    Set-Content -LiteralPath (Get-PidFile $Name) -Value $proc.Id -Encoding ascii
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    foreach ($port in $WaitPorts) {
        while (-not (Test-Port $port)) {
            if ($proc.HasExited) { throw "$Name exited (code $($proc.ExitCode)); see $err and $out" }
            if ((Get-Date) -gt $deadline) { throw "$Name did not open port $port in $TimeoutSeconds s; see $err" }
            Start-Sleep -Milliseconds 300
        }
    }
    Write-Host ("[ok  ] {0,-9} pid {1}" -f $Name, $proc.Id)
}

# ---------------------------------------------------------------- Redis
# Append-only file in .tools\data\redis, so queued tasks and sessions survive a restart.
$redisDir = (Join-Path $Data 'redis') -replace '\\', '/'
Start-Service2 -Name 'redis' -File (Join-Path $Tools 'redis\redis-server.exe') -WorkDir (Join-Path $Tools 'redis') -WaitPorts @(6379) -Arguments @(
    '--bind', '127.0.0.1', '--port', '6379', '--dir', $redisDir,
    '--appendonly', 'yes', '--loglevel', 'warning')

# ---------------------------------------------------------------- S3 (Versity S3 Gateway)
$env:ROOT_ACCESS_KEY_ID = $cfg.AWS_ACCESS_KEY_ID
$env:ROOT_SECRET_ACCESS_KEY = $cfg.AWS_SECRET_ACCESS_KEY
$s3Port = ([Uri]$cfg.AWS_S3_ENDPOINT_URL).Port
Start-Service2 -Name 's3' -File (Join-Path $Tools 'versitygw\versitygw.exe') -WorkDir $Tools -WaitPorts @($s3Port) -Arguments @(
    '--port', "127.0.0.1:$s3Port", '--port', "[::1]:$s3Port", '--quiet',
    'posix', '--object-lock-mode', 'local', '--sidecar', (Join-Path $Data 's3\meta'), (Join-Path $Data 's3\root'))
Remove-Item Env:ROOT_ACCESS_KEY_ID, Env:ROOT_SECRET_ACCESS_KEY
Invoke-Native { & $Python (Join-Path $PSScriptRoot 's3_init.py') } | ForEach-Object { Write-Host "       $_" }
if ($LASTEXITCODE -ne 0) { throw 'creating the buckets failed' }

# ---------------------------------------------------------------- API
if ($null -eq (Get-ServiceProcess 'api')) {
    Invoke-Native { & $Python manage.py migrate --noinput } | Set-Content -LiteralPath (Join-Path $Logs 'migrate.log')
    if ($LASTEXITCODE -ne 0) { throw "migrate failed; see $(Join-Path $Logs 'migrate.log')" }
    Write-Host '[ok  ] migrate'
}
Start-Service2 -Name 'api' -File $Python -WaitPorts @($ApiPort) -TimeoutSeconds 90 -Arguments @(
    '-m', 'uvicorn', 'config.asgi:application', '--host', '127.0.0.1', '--port', "$ApiPort")

# ---------------------------------------------------------------- live transcoder runner
$runnerPort = [int]($cfg.LIVE_RUNNER_ADDRESS -split ':')[-1]
Start-Service2 -Name 'runner' -File $Python -WaitPorts @($runnerPort) -Arguments @(
    '-m', 'workers.live', 'runner', $cfg.LIVE_RUNNER_ADDRESS)

# ---------------------------------------------------------------- MediaMTX
# infra\mediamtx\mediamtx.yml with the Windows bits: the hook URL with the secret in its query,
# the venv's Python for the hooks, the API on loopback. Commands run in backend\ (MediaMTX's cwd).
# Forward slashes: MediaMTX splits commands like a POSIX shell, where a backslash escapes.
# '$' doubled: these go into regex replacement strings.
$py = ($Python -replace '\\', '/').Replace('$', '$$')
$hook = ($cfg.LIVE_HOOK_URL.TrimEnd('/') + '/auth?secret=' + [Uri]::EscapeDataString($cfg.LIVE_HOOK_SECRET)).Replace('$', '$$')
$yaml = Get-Content -LiteralPath (Join-Path $Repo 'infra\mediamtx\mediamtx.yml') -Raw
$edits = [ordered]@{
    '(?m)^apiAddress: .*$'        = 'apiAddress: 127.0.0.1:9997'
    '(?m)^rtmpAddress: .*$'       = "rtmpAddress: ${bind}:1935"
    '(?m)^srtAddress: .*$'        = "srtAddress: ${bind}:8890"
    '(?m)^authHTTPAddress: .*$'   = "authHTTPAddress: $hook"
    '(?m)^( +)runOnReady: .*$'    = "`$1runOnReady: '`"$py`" -m workers.live run'"
    '(?m)^( +)runOnNotReady: .*$' = "`$1runOnNotReady: '`"$py`" -m workers.live not-ready'"
}
foreach ($pattern in $edits.Keys) {
    if ($yaml -notmatch $pattern) { throw "infra\mediamtx\mediamtx.yml has no line matching $pattern" }
    $yaml = [regex]::Replace($yaml, $pattern, $edits[$pattern])
}
$yaml = "# Generated by scripts\native\start.ps1 from infra\mediamtx\mediamtx.yml. Do not edit.`n" + $yaml
# MediaMTX 1.22 adds a MoQ server on every interface by default; Vaultstream doesn't use it.
if ($yaml -notmatch '(?m)^moq:') { $yaml = $yaml.TrimEnd() + "`n`nmoq: no`n" }
$mtxConfig = Join-Path $Tools 'mediamtx\vaultstream.yml'
[IO.File]::WriteAllText($mtxConfig, $yaml, (New-Object Text.UTF8Encoding($false)))
Start-Service2 -Name 'mediamtx' -File (Join-Path $Tools 'mediamtx\mediamtx.exe') -WaitPorts @(9997, 1935) -Arguments @($mtxConfig)

# ---------------------------------------------------------------- Celery
# Prefork does not work on Windows: threads.
$concurrency = if ($env:WORKER_CONCURRENCY) { $env:WORKER_CONCURRENCY } else { '4' }
Start-Service2 -Name 'worker' -File $Python -Arguments @(
    '-m', 'celery', '-A', 'config', 'worker', '-Q', 'default,media,packaging,captions',
    '--pool=threads', '-c', $concurrency,
    '-n', 'native@vaultstream', '--loglevel', 'INFO')
# Beat's own pidfile outlives a Windows restart (stop.ps1 never ran), and beat then refuses to
# start ("Pidfile already exists"). When our beat isn't running, that file is stale.
$beatPidFile = Join-Path $RunDir 'celerybeat.internal.pid'
if ($null -eq (Get-ServiceProcess 'beat') -and (Test-Path -LiteralPath $beatPidFile)) {
    Remove-Item -LiteralPath $beatPidFile -Force
}
Start-Service2 -Name 'beat' -File $Python -Arguments @(
    '-m', 'celery', '-A', 'config', 'beat', '--loglevel', 'INFO',
    '--pidfile', (Join-Path $RunDir 'celerybeat.internal.pid'))

# ---------------------------------------------------------------- dev servers
# Run as background processes like the rest, so they keep running when the terminal that
# started them closes. Each one reads the addresses Set-StackEnvironment exported.
if (-not $NoFrontend) {
    $node = (Get-Command node -ErrorAction SilentlyContinue).Source
    if (-not $node) { throw 'Node.js is not on PATH: install it, or start with -NoFrontend' }
    $apps = Join-Path $Frontend 'apps'
    if (-not (Test-Path -LiteralPath (Join-Path $apps 'dashboard\node_modules'))) {
        throw "No node_modules in frontend\: run 'pnpm install' in frontend\ first, or start with -NoFrontend"
    }
    Start-Service2 -Name 'dashboard' -File $node -WorkDir (Join-Path $apps 'dashboard') -WaitPorts @($DashboardPort) -Arguments @(
        (Join-Path $apps 'dashboard\node_modules\vite\bin\vite.js'), '--port', "$DashboardPort", '--strictPort')
    Start-Service2 -Name 'player' -File $node -WorkDir (Join-Path $apps 'player') -WaitPorts @($PlayerPort) -Arguments @(
        (Join-Path $apps 'player\node_modules\vite\bin\vite.js'), '--port', "$PlayerPort", '--strictPort')
    Start-Service2 -Name 'site' -File $node -WorkDir (Join-Path $apps 'site') -WaitPorts @($SitePort) -TimeoutSeconds 180 -Arguments @(
        (Join-Path $apps 'site\node_modules\next\dist\bin\next'), 'dev', '--port', "$SitePort")

    # The docs' API reference is generated from the public OpenAPI schema first, as `pnpm dev`
    # does. Docusaurus needs a bigger heap than Node's default for that reference.
    if ($null -eq (Get-ServiceProcess 'docs')) {
        $docsDir = Join-Path $apps 'docs'
        $docusaurus = Join-Path $docsDir 'node_modules\@docusaurus\core\bin\docusaurus.mjs'
        Push-Location $docsDir
        try {
            $previous = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            & $node 'scripts\copy-openapi.mjs' 2>&1 | Out-Null
            & $node $docusaurus clean-api-docs all 2>&1 | Out-Null
            & $node $docusaurus gen-api-docs all 2>&1 | Set-Content -LiteralPath (Join-Path $Logs 'docs-api.log')
            $code = $LASTEXITCODE
            $ErrorActionPreference = $previous
        } finally { Pop-Location }
        if ($code -ne 0) { throw "generating the docs API reference failed; see $(Join-Path $Logs 'docs-api.log')" }
    }
    $env:NODE_OPTIONS = '--max-old-space-size=8192'
    try {
        Start-Service2 -Name 'docs' -File $node -WorkDir (Join-Path $apps 'docs') -WaitPorts @($DocsPort) -TimeoutSeconds 420 -Arguments @(
            (Join-Path $apps 'docs\node_modules\@docusaurus\core\bin\docusaurus.mjs'), 'start', '--port', "$DocsPort", '--no-open')
    } finally {
        Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
    }
}

Write-Host ''
Write-Host 'Vaultstream is up (status: scripts\native\status.ps1, stop: scripts\native\stop.ps1).'
if (-not $NoFrontend) {
    Write-Host "  Dashboard      $DashboardUrl   (sign in: demo@vaultstream.dev / vaultstream-demo-2026)"
    Write-Host "  Player demo    $PlayerUrl/v1/?demo=1"
    Write-Host "  Site           $SiteUrl/"
    Write-Host "  Docs           $DocsUrl"
}
Write-Host "  API            $ApiUrl   (health /healthz, docs /api/docs/)"
Write-Host "  S3             $($cfg.AWS_S3_ENDPOINT_URL)   (key $($cfg.AWS_ACCESS_KEY_ID))"
Write-Host "  RTMP ingest    rtmp://localhost:1935/live   (OBS server; stream key from the dashboard)"
Write-Host "  Logs           $Logs"
