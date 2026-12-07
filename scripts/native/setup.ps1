<#
.SYNOPSIS
  Download the tools the native Windows stack needs into .tools\ (no Docker, no admin).

.DESCRIPTION
  Pinned versions from the projects' own release pages. Every archive is checked against the
  SHA-256 pinned below; where the project publishes a checksum file, the pinned value is also
  compared with it, so a wrong pin fails loudly. Idempotent: a tool whose executable is already
  in place is skipped, and a cached archive with the right hash is not downloaded again.

    powershell -ExecutionPolicy Bypass -File scripts\native\setup.ps1

  What it fetches (all free and open source):
    FFmpeg + ffprobe   gyan.dev build (GPL), from gyan's GitHub mirror GyanD/codexffmpeg
    Shaka Packager     shaka-project/shaka-packager (BSD), packager-win-x64.exe
    MediaMTX           bluenviron/mediamtx (MIT), windows_amd64 zip
    Versity S3 Gateway versity/versitygw (Apache 2.0): the S3 server. MinIO's community
                       binaries are no longer served (dl.min.io answers 410 Gone), see README.
    Redis              redis-windows/redis-windows: the official Redis source built for Windows
                       (msys2) by that project's GitHub Actions. Redis has no official Windows
                       build. Garnet was tried first and dropped: its blocking list pops (BRPOP)
                       sometimes never return, which stalls the Celery worker.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Tools = Join-Path $Repo '.tools'
$Downloads = Join-Path $Tools 'downloads'
New-Item -ItemType Directory -Force -Path $Tools, $Downloads | Out-Null

$Pins = @(
    @{
        Name     = 'FFmpeg 9.1 (gyan.dev essentials)'
        Url      = 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip'
        File     = 'ffmpeg-9.1-essentials_build.zip'
        Sha256   = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
        Published = 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip.sha256'
        Target   = 'ffmpeg'
        Check    = 'ffmpeg\bin\ffmpeg.exe'
        Flatten  = 'ffmpeg-9.1-essentials_build'
    },
    @{
        Name     = 'Shaka Packager v3.9.3'
        Url      = 'https://github.com/shaka-project/shaka-packager/releases/download/v3.9.3/packager-win-x64.exe'
        File     = 'packager-win-x64-v3.9.3.exe'
        Sha256   = 'ef9cdc9f09cd86321f995c4a6b8dcaf96bcc853707caaf304cb9a0e76f6d68f6'
        Target   = 'shaka'
        Check    = 'shaka\packager.exe'
        CopyAs   = 'packager.exe'
    },
    @{
        Name     = 'MediaMTX v1.22.1'
        Url      = 'https://github.com/bluenviron/mediamtx/releases/download/v1.22.1/mediamtx_v1.22.1_windows_amd64.zip'
        File     = 'mediamtx_v1.22.1_windows_amd64.zip'
        Sha256   = '6e089bab90e6bc95ac1493665935c27c6f0c317df085785f14ed704c366b80a2'
        Published = 'https://github.com/bluenviron/mediamtx/releases/download/v1.22.1/checksums.sha256'
        Target   = 'mediamtx'
        Check    = 'mediamtx\mediamtx.exe'
    },
    @{
        Name     = 'Versity S3 Gateway v1.11.0'
        Url      = 'https://github.com/versity/versitygw/releases/download/v1.11.0/versitygw_v1.11.0_Windows_x86_64.zip'
        File     = 'versitygw_v1.11.0_Windows_x86_64.zip'
        Sha256   = '2c647cf9ed07ba9d35fdfbb38bb139bc8fde15dc0c94775cacfdf8ba4fdaf33a'
        Published = 'https://github.com/versity/versitygw/releases/download/v1.11.0/checksums.txt'
        Target   = 'versitygw'
        Check    = 'versitygw\versitygw.exe'
        Flatten  = 'versitygw_v1.11.0_Windows_x86_64'
    },
    @{
        # SHA-256 is the digest GitHub shows for this release asset.
        Name     = 'Redis 8.12.0 for Windows (msys2 build)'
        Url      = 'https://github.com/redis-windows/redis-windows/releases/download/8.12.0/Redis-8.12.0-Windows-x64-msys2.zip'
        File     = 'Redis-8.12.0-Windows-x64-msys2.zip'
        Sha256   = '867e67057399f016ca836379cfffba4f7ba6aeb410227f85c465071235f83140'
        Target   = 'redis'
        Check    = 'redis\redis-server.exe'
        Flatten  = 'Redis-8.12.0-Windows-x64-msys2'
    }
)

function Get-Hash([string]$Path, [string]$Algorithm = 'SHA256') {
    (Get-FileHash -Algorithm $Algorithm -LiteralPath $Path).Hash.ToLowerInvariant()
}

function Test-Archive($Pin, [string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $false }
    if ((Get-Hash $Path) -ne $Pin.Sha256) { return $false }
    if ($Pin.Sha512 -and (Get-Hash $Path 'SHA512') -ne $Pin.Sha512) { return $false }
    return $true
}

function Confirm-Published($Pin) {
    # The project's own checksum file must list the pinned hash.
    if (-not $Pin.Published) { return }
    $sums = Join-Path $Downloads ($Pin.File + '.published.txt')
    & curl.exe -fsSL --retry 3 -o $sums $Pin.Published
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "  could not fetch the published checksums ($($Pin.Published)); relying on the pin"
        return
    }
    $text = (Get-Content -LiteralPath $sums -Raw).ToLowerInvariant()
    if (-not $text.Contains($Pin.Sha256)) {
        throw "$($Pin.Name): the pinned SHA-256 is not in $($Pin.Published)"
    }
    Write-Host "  published checksum matches the pin"
}

foreach ($pin in $Pins) {
    $check = Join-Path $Tools $pin.Check
    if (Test-Path -LiteralPath $check) {
        Write-Host "[skip] $($pin.Name): $($pin.Check) is already there"
        continue
    }
    Write-Host "[get ] $($pin.Name)"
    $archive = Join-Path $Downloads $pin.File
    if (-not (Test-Archive $pin $archive)) {
        & curl.exe -fsSL --retry 3 -o $archive $pin.Url
        if ($LASTEXITCODE -ne 0) { throw "download failed: $($pin.Url)" }
    }
    $sha = Get-Hash $archive
    if ($sha -ne $pin.Sha256) {
        Remove-Item -LiteralPath $archive -Force
        throw "$($pin.Name): SHA-256 mismatch (got $sha, pinned $($pin.Sha256))"
    }
    Write-Host "  SHA-256 $sha OK"
    if ($pin.Sha512) {
        if ((Get-Hash $archive 'SHA512') -ne $pin.Sha512) { throw "$($pin.Name): SHA-512 mismatch" }
        Write-Host "  SHA-512 matches Microsoft's release metadata"
    }
    Confirm-Published $pin

    $target = Join-Path $Tools $pin.Target
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    if ($pin.CopyAs) {
        Copy-Item -LiteralPath $archive -Destination (Join-Path $target $pin.CopyAs)
    } else {
        & tar.exe -xf $archive -C $target
        if ($LASTEXITCODE -ne 0) { throw "could not unpack $archive" }
        if ($pin.Flatten) {
            $inner = Join-Path $target $pin.Flatten
            Get-ChildItem -LiteralPath $inner -Force | Move-Item -Destination $target
            Remove-Item -LiteralPath $inner -Recurse -Force
        }
    }
    if (-not (Test-Path -LiteralPath $check)) { throw "$($pin.Name): $($pin.Check) missing after unpacking" }
    Write-Host "  installed in .tools\$($pin.Target)"
}

# Versions, as the binaries report them.
Write-Host ''
Write-Host ('ffmpeg     ' + ((& (Join-Path $Tools 'ffmpeg\bin\ffmpeg.exe') -hide_banner -version | Select-Object -First 1)))
Write-Host ('ffprobe    ' + ((& (Join-Path $Tools 'ffmpeg\bin\ffprobe.exe') -hide_banner -version | Select-Object -First 1)))
Write-Host ('packager   ' + ((& (Join-Path $Tools 'shaka\packager.exe') --version 2>&1 | Select-Object -First 1)))
Write-Host ('mediamtx   ' + ((& (Join-Path $Tools 'mediamtx\mediamtx.exe') --version 2>&1 | Select-Object -First 1)))
Write-Host ('versitygw  ' + ((& (Join-Path $Tools 'versitygw\versitygw.exe') --version 2>&1 | Select-Object -First 1)))
Write-Host ('redis      ' + ((& (Join-Path $Tools 'redis\redis-server.exe') --version 2>&1 | Select-Object -First 1)))
Write-Host ''
Write-Host 'Done. Start the stack with scripts\native\start.ps1'
