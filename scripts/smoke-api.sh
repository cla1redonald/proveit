#!/usr/bin/env bash
# Free check that the deployed API answers. An empty POST passes the rate limiter and the spend
# check, then fails validation with a 400, so Claude is never called. Anything else is a fault.
set -u
fail=0
body=$(mktemp); trap 'rm -f "$body"' EXIT
for path in /api/fast /api/chat; do
  code=$(curl -sS -m 30 -o "$body" -w '%{http_code}' -X POST \
    -H 'content-type: application/json' --data '{}' "${BASE_URL%/}$path")
  if [ "$code" = 400 ] || [ "$code" = 429 ]; then
    echo "smoke-api: POST $path gave $code, as expected"
  elif [ "$code" = 503 ] && grep -qE '"reason": ?"(global_cap|per_ip_cap)"' "$body"; then
    echo "smoke-api: POST $path gave 503 because today's spend ceiling is reached, which is working"
  else
    echo "::error::smoke-api: POST $path gave $code, expected 400"; fail=1
  fi
done
exit $fail
