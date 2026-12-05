#!/usr/bin/env bash
# runtime-smoke-test.sh — the gate the FocusBoard 504 taught us we needed.
#
# Green build + passing tests + successful deploy + passing code-review do NOT mean the
# code works at runtime. (Proof: a Hono catch-all compiled, 661 tests passed, the build
# + Vercel deploy went green, and the independent review passed — yet EVERY route 504'd
# because a Web handler ran on the Node runtime. The 25 tests passed because they call
# app.fetch() in-process, bypassing the deploy adapter.) AND a healthy API can sit behind
# a broken UI (or vice-versa), so this gate hits BOTH: live HTTP endpoints and the real
# rendered UI via Playwright — exactly the kind of pass a human does by hand.
#
# Deploy-conditional: only runs when a deploy URL is present (skips cleanly otherwise).
# Override: [no-smoke] in a commit message (mirrors [no-test]/[no-docs]).
#
# Config:
#   SHIPIT_DEPLOY_URL          deployed base URL (or pass as $1). No URL → skip.
#   SHIPIT_SMOKE_PATHS         comma-separated API/page paths to curl (default "/").
#                              Set this to CRITICAL routes — a SPA root often 200s while
#                              /api/* 504s, the exact FocusBoard failure a root check misses.
#   SHIPIT_SMOKE_UI            "1" → also drive the rendered UI with Playwright (ui-smoke.mjs).
#   SHIPIT_SMOKE_UI_URL        page to load for the UI check (default = SHIPIT_DEPLOY_URL).
#   SHIPIT_SMOKE_SELECTOR      selector that must render (default "body").
#   SHIPIT_SMOKE_FAIL_ON_CONSOLE  "1" → fail on browser console errors (default: warn).
#   SHIPIT_SMOKE_BASE          git base for the [no-smoke] scan (default origin/main).
#   SHIPIT_SMOKE_HEAD          git head for the [no-smoke] scan (default HEAD). CI sets this to
#                              the deployed sha, because CI checks out the BASE branch (below).
#
# TRUST BOUNDARY (2026-12): SHIPIT_SMOKE_AUTH_CMD and SHIPIT_SMOKE_E2E_CMD are run with
# `bash -c`, and the authed tier holds SHIPIT_SMOKE_AUTH_TOKEN. Whoever controls the config
# controls a shell in that job. So in CI the config and this script MUST come from the base
# branch, never from the commit under test: runtime-smoke.yml checks out the default branch
# and only then sources smoke.conf. Do not "fix" that workflow to check out the deployed sha.
#
#   SHIPIT_SMOKE_TIERS         which tiers this run is responsible for, comma-separated, from
#                              http,authed,ui,e2e (default: all four). CI splits the work:
#                              runtime-smoke.yml runs http,ui,e2e with NO secret in the job;
#                              runtime-smoke-authed.yml runs authed in an environment-bound job.
#                              A tier left out here is someone else's job, not a skipped one.
#
# RESULT is one of pass | fail | skipped, and a skip never prints "runtime-smoke OK":
#   skipped = no deploy URL, a [no-smoke] override, or zero checks actually ran.
# PARTIAL: a tier that was REQUESTED (in SHIPIT_SMOKE_TIERS and configured) but did not run
# is never folded into a clean pass. The exit code stays 0, but the result line reads
# "PASS (partial): N check(s) passed; NOT RUN: ui (playwright missing), authed (no token)",
# a warning annotation is raised, and $GITHUB_OUTPUT gets not_run=ui,authed. The cases:
#   ui      SHIPIT_SMOKE_UI=1 but Playwright is not installed, or the page answered 401/403
#           (deployment protection: the login screen is not the app)
#   authed  SHIPIT_SMOKE_AUTH_PATHS / _AUTH_CMD are set but there is no SHIPIT_SMOKE_AUTH_TOKEN
# The result goes to stdout, to $GITHUB_OUTPUT (result=…, not_run=…) and to $GITHUB_STEP_SUMMARY.

set -uo pipefail

not_run_tiers=""; not_run_detail=""
not_run() { # not_run <tier> <reason>   (a requested tier that did not run)
  not_run_tiers="${not_run_tiers}${not_run_tiers:+,}$1"
  not_run_detail="${not_run_detail}${not_run_detail:+, }$1 ($2)"
  echo "::warning::runtime-smoke: tier '$1' was requested but did NOT run: $2"
}

finish() { # finish <pass|fail|skipped> <one-line reason>
  local result="$1" why="$2" partial=""
  [ -n "$not_run_tiers" ] && partial="NOT RUN: $not_run_detail"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf 'result=%s\n' "$result" >> "$GITHUB_OUTPUT"
    printf 'not_run=%s\n' "$not_run_tiers" >> "$GITHUB_OUTPUT"
  fi
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    case "$result" in
      pass)    if [ -n "$partial" ]; then
                 printf '### Runtime smoke: PASS (partial)\n\n%s\n\n**%s**\n' "$why" "$partial" >> "$GITHUB_STEP_SUMMARY"
               else
                 printf '### Runtime smoke: PASS\n\n%s\n' "$why" >> "$GITHUB_STEP_SUMMARY"
               fi ;;
      fail)    printf '### Runtime smoke: FAIL\n\n%s\n%s\n' "$why" "${partial:+
**$partial**}" >> "$GITHUB_STEP_SUMMARY" ;;
      skipped) printf '### Runtime smoke: NOT RUN (this is not a pass)\n\n%s\n%s\n' "$why" "${partial:+
**$partial**}" >> "$GITHUB_STEP_SUMMARY" ;;
    esac
  fi
  case "$result" in
    pass)    if [ -n "$partial" ]; then
               echo "::warning::runtime-smoke PASS (partial): $why; $partial"
               echo "runtime-smoke PASS (partial): $why; $partial"
             else
               echo "runtime-smoke OK: $why"
             fi
             exit 0 ;;
    skipped) echo "::warning::runtime-smoke SKIPPED (not a pass): $why${partial:+; $partial}"
             echo "runtime-smoke: RESULT=skipped"; exit 0 ;;
    *)       echo "::error::runtime-smoke FAILED: $why${partial:+; $partial}"; exit 1 ;;
  esac
}

TIERS=",${SHIPIT_SMOKE_TIERS:-http,authed,ui,e2e},"
tier() { case "$TIERS" in *",$1,"*) return 0 ;; *) return 1 ;; esac; }   # tier <name> → is it ours?

URL="${SHIPIT_DEPLOY_URL:-${1:-}}"
if [ -z "$URL" ]; then
  finish skipped "no deploy URL (set SHIPIT_DEPLOY_URL or pass one), nothing was checked"
fi
if git log --format='%B' "${SHIPIT_SMOKE_BASE:-origin/main}..${SHIPIT_SMOKE_HEAD:-HEAD}" 2>/dev/null | grep -qiF '[no-smoke]'; then
  finish skipped "[no-smoke] override present in the commits under test"
fi

fail=0; checks=0

# ── 1. HTTP smoke: every path must answer non-5xx, non-timeout ────────────────
# A path may pin an EXACT expected status with "=NNN" (e.g. /api/capture=401,
# /api/health/deep=200). Without "=", any non-5xx passes. Exact pins catch routing
# regressions that hide behind "not a 5xx" — e.g. Vercel platform-404ing a path
# that should reach the router (FocusBoard's multi-segment [...path].ts bug).
http_check() {  # $1=path-spec  $2=auth-header-or-empty
  local spec="$1" auth="$2" p want full code
  p="${spec%%=*}"; want=""
  [ "$spec" != "$p" ] && want="${spec#*=}"
  full="${URL%/}${p}"
  checks=$((checks+1))
  if [ -n "$auth" ]; then
    code="$(curl -s -o /dev/null --max-time 25 -w '%{http_code}' -H "$auth" "$full" 2>/dev/null)"
  else
    code="$(curl -s -o /dev/null --max-time 25 -w '%{http_code}' "$full" 2>/dev/null)"
  fi
  # curl prints "000" on connect failure/timeout; normalise anything not a 3-digit code.
  printf '%s' "$code" | grep -qE '^[0-9]{3}$' || code="000"
  if [ "$code" = "000" ]; then
    echo "::error::runtime-smoke: $full TIMED OUT / unreachable (the exact FocusBoard failure mode)"; fail=1
  elif [ -n "$want" ] && [ "$code" != "$want" ]; then
    echo "::error::runtime-smoke: $full → HTTP $code, expected $want — routing/auth regression on the deployed artifact"; fail=1
  elif [ "$code" -ge 500 ]; then
    echo "::error::runtime-smoke: $full → HTTP $code (5xx) — deployed artifact is broken"; fail=1
  else
    echo "runtime-smoke: $full → HTTP $code ✓"
  fi
}

PATHS="${SHIPIT_SMOKE_PATHS-/}"   # unset → "/"; explicitly empty → no HTTP paths (reported as skipped if nothing else runs)
if tier http; then
  IFS=',' read -ra ARR <<< "$PATHS"
  for spec in ${ARR[@]+"${ARR[@]}"}; do   # the +… form: an empty array is not "unbound" on bash 3.2
    [ -n "$spec" ] || continue
    http_check "$spec" ""
  done
fi

# ── 1b. Authenticated tier (optional): data correctness, not just liveness ────
# Tiers 1+2 prove liveness/routing/auth — they CANNOT see wrong-rows-returned-to-
# an-authed-caller (FocusBoard's inbox status-filter bug passed every unauth gate).
# When a low-privilege test credential is present as a CI secret
# (SHIPIT_SMOKE_AUTH_TOKEN), this tier runs; without it, it skips with a note.
#   SHIPIT_SMOKE_AUTH_PATHS  same path[=NNN] syntax, curled WITH the Bearer token.
#   SHIPIT_SMOKE_AUTH_CMD    a project round-trip script (create → list-shows-it →
#                            delete), run with SHIPIT_DEPLOY_URL + the token in env.
#                            Reference implementation: FocusBoard's capture →
#                            inbox → dismiss loop in its .shipit-gates copy.
if ! tier authed; then
  echo "runtime-smoke: authed tier is not this run's job (SHIPIT_SMOKE_TIERS), it runs in the environment-bound workflow."
elif [ -n "${SHIPIT_SMOKE_AUTH_TOKEN:-}" ]; then
  if [ -n "${SHIPIT_SMOKE_AUTH_PATHS:-}" ]; then
    IFS=',' read -ra AARR <<< "$SHIPIT_SMOKE_AUTH_PATHS"
    for spec in ${AARR[@]+"${AARR[@]}"}; do
      [ -n "$spec" ] || continue
      http_check "$spec" "Authorization: Bearer $SHIPIT_SMOKE_AUTH_TOKEN"
    done
  fi
  if [ -n "${SHIPIT_SMOKE_AUTH_CMD:-}" ]; then
    echo "runtime-smoke[authed]: running round-trip → $SHIPIT_SMOKE_AUTH_CMD"
    checks=$((checks+1))
    if SHIPIT_DEPLOY_URL="$URL" bash -c "$SHIPIT_SMOKE_AUTH_CMD"; then
      echo "runtime-smoke[authed]: round-trip ✓"
    else
      echo "::error::runtime-smoke[authed]: round-trip FAILED — wrong data to an authed caller on the deployed artifact"; fail=1
    fi
  fi
elif [ -n "${SHIPIT_SMOKE_AUTH_PATHS:-}${SHIPIT_SMOKE_AUTH_CMD:-}" ]; then
  # Configured but no credential: that is a requested tier that did not run, not a pass.
  not_run authed "no token"
else
  echo "runtime-smoke: authed tier not configured (liveness only; this tier is what sees data correctness)."
fi

# ── 2. UI smoke: the real rendered page (Playwright) ──────────────────────────
if tier ui && [ "${SHIPIT_SMOKE_UI:-0}" = "1" ]; then
  here="$(cd "$(dirname "$0")" && pwd)"
  if command -v node >/dev/null 2>&1 && node -e "require.resolve('playwright')" >/dev/null 2>&1; then
    # ui-smoke.mjs exits 0 when the page is auth-gated (401/403) because the login screen
    # is not the app. It writes the reason here so that skip is reported, not counted.
    ui_skip="$(mktemp 2>/dev/null || echo "/tmp/shipit-ui-skip.$$")"; : > "$ui_skip"
    if SHIPIT_SMOKE_UI_URL="${SHIPIT_SMOKE_UI_URL:-$URL}" SHIPIT_SMOKE_UI_SKIP_FILE="$ui_skip" node "$here/ui-smoke.mjs"; then
      if [ -s "$ui_skip" ]; then not_run ui "$(head -1 "$ui_skip")"; else checks=$((checks+1)); fi
    else
      checks=$((checks+1)); fail=1
    fi
    rm -f "$ui_skip"
  else
    echo "runtime-smoke: UI check requested but Playwright isn't installed: run 'npm i -D playwright && npx playwright install chromium'."
    not_run ui "playwright missing"
  fi
fi

# ── 3. Full E2E suite (optional): the project's Cypress / Playwright Test / Cucumber ──
# This gate is the always-on FLOOR (liveness + render). Your real user-FLOW tests live
# in a proper E2E suite — point this at it and ShipIt runs it against the DEPLOYED
# artifact. The deploy URL is exported as both SHIPIT_DEPLOY_URL and BASE_URL so the
# suite can target it (Cypress baseUrl, Playwright baseURL, a BASE_URL your steps read).
#   e.g.  SHIPIT_SMOKE_E2E_CMD="npx playwright test"
#         SHIPIT_SMOKE_E2E_CMD="npx cypress run --config baseUrl=$SHIPIT_DEPLOY_URL"
#         SHIPIT_SMOKE_E2E_CMD="npx cucumber-js"
if tier e2e && [ -n "${SHIPIT_SMOKE_E2E_CMD:-}" ]; then
  echo "runtime-smoke: running E2E suite → $SHIPIT_SMOKE_E2E_CMD"
  checks=$((checks+1))
  if SHIPIT_DEPLOY_URL="$URL" BASE_URL="$URL" bash -c "$SHIPIT_SMOKE_E2E_CMD"; then
    echo "runtime-smoke: E2E suite passed ✓"
  else
    echo "::error::runtime-smoke: E2E suite FAILED against $URL"; fail=1
  fi
fi

if [ "$fail" -ne 0 ]; then
  finish fail "the deployed artifact is broken at runtime despite green CI ($URL)"
fi
if [ "$checks" -eq 0 ]; then
  finish skipped "zero checks ran against $URL (tiers in scope: ${SHIPIT_SMOKE_TIERS:-http,authed,ui,e2e}; nothing configured for them, or every requested tier did not run)"
fi
finish pass "$checks check(s) passed against $URL"
