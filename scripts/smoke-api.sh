#!/usr/bin/env bash
# Free check that the deployed API answers. An empty POST passes the rate limiter and the spend
# check, then fails validation with a 400, so Claude is never called. Anything else is a fault.
set -u
fail=0
for path in /api/fast /api/chat; do
  code=$(curl -sS -m 30 -o /dev/null -w '%{http_code}' -X POST \
    -H 'content-type: application/json' --data '{}' "${BASE_URL%/}$path")
  # 503 means today's spend ceiling is reached and 429 that the limiter is counting: both work.
  case "$code" in
    400|429|503) echo "smoke-api: POST $path gave $code, as expected" ;;
    *) echo "::error::smoke-api: POST $path gave $code, expected 400"; fail=1 ;;
  esac
done
exit $fail
