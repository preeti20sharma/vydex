#!/bin/sh
# MediaMTX hook helper: `live-hook not-ready` (runOnNotReady) tells Django the encoder left, so
# the broadcast ends and its recording starts. MediaMTX sets MTX_PATH and MTX_SOURCE_ID.
set -eu
event="${1:?usage: live-hook not-ready}"
url="${LIVE_HOOK_URL:-http://web:8000/internal/live}"
body=$(printf '{"path":"%s","sourceId":"%s"}' "${MTX_PATH:-}" "${MTX_SOURCE_ID:-}")
exec curl -fsS --max-time 10 --retry 3 --retry-all-errors \
  -H "Content-Type: application/json" \
  -H "X-Live-Hook-Secret: ${LIVE_HOOK_SECRET:-}" \
  --data "$body" "${url%/}/${event}"
