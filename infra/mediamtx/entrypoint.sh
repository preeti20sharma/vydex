#!/bin/sh
# Start MediaMTX with the Django auth hook. LIVE_HOOK_SECRET goes in the hook URL's query because
# MediaMTX can't add headers to it; the hook is reachable only on the private network.
set -eu
: "${LIVE_HOOK_SECRET:?Set LIVE_HOOK_SECRET (the same value as the API)}"
: "${LIVE_HOOK_URL:=http://web:8000/internal/live}"
export LIVE_HOOK_URL
export MTX_AUTHHTTPADDRESS="${LIVE_HOOK_URL%/}/auth?secret=${LIVE_HOOK_SECRET}"
cd /app
exec mediamtx "${MEDIAMTX_CONFIG:-/mediamtx.yml}"
