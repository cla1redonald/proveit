# ProveIt Web

> **Try it: [proveit.tools](https://proveit.tools)** — paste a product idea and get evidence-backed assumption checks in under 90 seconds.

ProveIt Web is the public-facing surface of [ProveIt](../README.md), a structured product validation tool for product managers. It puts the same methodology behind the Claude Code plugin in a browser, with no install or terminal required.

There are two modes: a **Fast Check** that takes a minute or two for an early-warning assumption scan, and a multi-turn **Full Validation** chat that walks through structured discovery, live web research, scored findings, and a downloadable summary.

![ProveIt home page — Roami Deep Tay palette, Playfair Display hero, Kinfolk-magazine section labels](public/screenshot.png)

---

## Two modes

### Fast Check

Single shot. Paste your idea, get three assumption verdict cards (Supported / Weak / Contradicted) with linked evidence from a live web search, in a minute or two. No conversation. Results are ephemeral by design — they don't persist across page refreshes. Useful as an early-warning scan before committing time to a full validation.

### Full Validation

Conversational. A chat interface guides you through:

1. **Brain dump** — get the idea out fast, no frameworks
2. **Discovery** — targeted questions across desirability, viability, feasibility
3. **Live web research** — competitor scan, market evidence, viability signals via Anthropic's native web search tool, with the search-query log shown live in the UI so the user can see what's being looked up
4. **Findings** — confidence scores, kill signals (when evidence supports them), recommendation
5. **Download** — a `discovery.md` summary you can paste into Linear, Notion, Slack, or anywhere

On completion, a pointer below the Download button surfaces the full plugin pipeline (`/proveit` in Claude Code) for PMs who want the full handoff bundle: `discovery.md`, `spec.md`, slide deck, `design-brief.md`, and paste-ready Claude Design prompts.

The session persists in localStorage so you can close the tab and resume later from the same browser.

---

## Shared score cards

Two addresses show the three scores of a Full Validation. Both take the same details in the query string: `d`, `v` and `f` (Desirability, Viability and Feasibility, each from 1 to 10 with at most one decimal place) and an optional `name` for the idea.

```
/share?d=7&v=5.5&f=6&name=Copper%20Desk             the public page
/api/share-card?d=7&v=5.5&f=6&name=Copper%20Desk    the picture (1200 × 630 PNG)
```

The page shows the picture and offers it as the link preview, so LinkedIn and X show the card. Nothing is stored: the address holds everything, so anyone can edit it, and the page says the scores are not verified. A missing, repeated or invalid score gives "not found" on the page and a 400 from the picture.

A name keeps Latin letters, numbers and common punctuation, up to 60 characters. Everything else is removed, because the image tool would fetch fonts or emoji from other companies' servers to draw it. Browser analytics cuts both addresses at the `?`, and so do server error reports. PostHog session replay is off for the whole site, because it would record the name from the share page.

---

## Tech stack

- **Next.js 16** (App Router) on **React 19**, TypeScript end-to-end
- **Anthropic SDK** server-side only — `server-only` import guard prevents accidental bundling to the client
- **Roami Design System** — vendored Deep Tay palette and Playfair Display / system-ui / Fira Code typography
- **Tailwind CSS v4**
- **Zod** for input validation in the POST route handlers
- **next/og**, part of Next.js, to draw the score card
- **Upstash Redis** for distributed rate limiting (with an in-memory fallback for local dev only)
- **Vitest** + React Testing Library — 230 tests across unit + integration
- **Vercel** for hosting; Node.js runtime on the route handlers (Edge would break the Anthropic SDK)
- **No database, no auth** — server is stateless, session state lives in the browser

---

## Getting started

### Prerequisites

- Node.js ≥ 20
- npm ≥ 10

### Install + run

```bash
git clone https://github.com/cla1redonald/proveit.git
cd proveit/web
npm install
cp .env.local.example .env.local
```

Open `.env.local` and set:

```
ANTHROPIC_API_KEY=sk-ant-...
```

Then:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

For local dev, Upstash isn't required — the in-memory rate limiter is sufficient. For any deployment beyond yourself, see [Production checklist](#production-checklist) below.

---

## Environment variables

| Variable | Required | Description | Where to get it |
|----------|----------|-------------|-----------------|
| `ANTHROPIC_API_KEY` | Always | Server-side Anthropic API key for all AI calls | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) |
| `UPSTASH_REDIS_REST_URL` | Production | Upstash Redis REST endpoint for distributed rate limiting | [console.upstash.com/redis](https://console.upstash.com/redis) |
| `UPSTASH_REDIS_REST_TOKEN` | Production | Upstash Redis REST token | Same project as above |
| `DAILY_SPEND_CEILING_USD` | Recommended in production | Global daily Anthropic-spend ceiling. Default $5. When breached, `/api/chat` and `/api/fast` return 503 with a friendly message. | Pick a number you're willing to lose if abused |
| `PER_IP_DAILY_CEILING_USD` | Recommended in production | Per-IP daily Anthropic-spend ceiling. Default $1. Limits what one connection can spend. The global ceiling covers visitors who change address. | — |
| `SUPABASE_URL` | Recommended in production | Supabase project URL backing the waitlist (users who hit the spend cap and asked to be notified) | [supabase.com](https://supabase.com) |
| `SUPABASE_PUBLISHABLE_KEY` | Recommended in production | Supabase publishable / anon key. RLS on the waitlist table allows INSERT only — anon key cannot read or modify entries. | Same project as above |
| `RESEND_API_KEY` | Recommended in production | Resend API key for waitlist notification emails. Without it, submissions still land in Supabase but no email alert fires. | [resend.com](https://resend.com) — free tier 100 emails/day |
| `WAITLIST_NOTIFY_EMAIL` | Recommended in production | Address that receives the "new waitlist signup" notification email | Your own email |
| `WAITLIST_FROM_EMAIL` | Optional | From-address for notification emails. Defaults to `onboarding@resend.dev` (only delivers to your registered Resend email). Set to a verified-domain address once Resend domain verification is set up. | Resend dashboard |
| `NEXT_PUBLIC_POSTHOG_KEY` | Optional | PostHog project key for browser analytics. It starts only after a visitor opts in through the consent banner. | [posthog.com](https://posthog.com) project settings |
| `NEXT_PUBLIC_POSTHOG_HOST` | Optional | PostHog ingestion host. Defaults to `https://eu.i.posthog.com`. | — |
| `POSTHOG_SERVER_ENABLED` | Optional | Set to `true` only if server-side PostHog error/event telemetry has been reviewed and is wanted. Defaults to off. | — |
| `ALLOWED_ORIGIN` | Optional | Override the CORS allowed origin (defaults to the request `Host`) | — |

**Web search must be enabled.** Full Validation runs a live web research phase using Anthropic's native web search tool. An admin on your Anthropic Console account must enable it at **Settings → Privacy → Web Search**, otherwise the research phase fails. Fast Check doesn't need it.

---

## Production checklist

Before exposing this to anyone beyond yourself:

- [x] **Anthropic API key** set in production environment variables
- [ ] **Upstash provisioned** and `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` set. **Do not skip this.** The in-memory fallback is per-instance on serverless platforms — a single client can drain the Anthropic credit budget by issuing parallel requests across instances. Free tier (10K commands/day) is fine.
- [ ] **Daily spend ceilings configured** — `DAILY_SPEND_CEILING_USD` and `PER_IP_DAILY_CEILING_USD`. Caps blast radius of cost-spike abuse (viral distribution, VPN-rotation) that per-IP rate limiting alone can't catch. Defaults are $5 / $1 if unset; explicit values give you operational control. See [Architecture notes](#architecture-notes).
- [ ] **Web search enabled** on the Anthropic Console (Settings → Privacy → Web Search)
- [ ] **Privacy notice and analytics consent** reviewed against the deployed data flows
- [ ] **Smoke-test the live URL** after deploy: hit `POST /api/fast` with a real idea and confirm a streamed response with citations comes back. Don't trust "Aliased" output alone.

---

## Development

```bash
npm run dev        # Local dev server at localhost:3000
npm run build      # Production build
npm run lint       # ESLint
npm run test       # Vitest in watch mode
npm run test:run   # Vitest one-shot
```

Tests live in `tests/unit/` (component + utility tests) and `tests/integration/` (API route handler tests). The route handler tests mock the Anthropic SDK at module level via Vitest.

---

## Deployment

Deploys to Vercel from the `cla1redonald/proveit` repo with `web/` set as the project root.

1. Connect the repo in Vercel
2. Set **Root Directory** to `web`
3. Add the environment variables above (Production + Preview as needed)
4. Provision Upstash for Redis via the Vercel marketplace OR set the Upstash REST values manually
5. Deploy

The `web/vercel.json` declares the build/install commands. Route handlers run in Node.js (the Anthropic SDK uses Node built-ins; Edge runtime would break).

### Runtime smoke gate

After every Vercel deploy (preview and production), `.github/workflows/runtime-smoke.yml` checks the deployed URL. The checks are set in `.shipit-gates/smoke.conf`: `GET /` and `GET /api/waitlist` must not return a 5xx or time out, and the page must render a `main` element in a real browser (Playwright). The `/api` routes that call Claude are POST only (`GET /api/share-card` only draws a picture), so these GETs never trigger an LLM call. They never reach the rate limiter either, so `scripts/smoke-api.sh` also sends an empty POST to `/api/fast` and `/api/chat` and expects a 400: that goes through the limiter and is refused before Claude is called, so it is free. The gate scripts are ShipIt V4 gates v4.1.0 (see `.shipit-gates/.version`).

Three things to know:

- **The smoke workflow holds no secret, and must never hold one.** For the `deployment_status` event GitHub runs the workflow file from the deployed commit, so a pull request can rewrite that file and read any secret it names. `tests/unit/smoke-workflow-secrets.test.ts` fails if a `deployment_status` workflow names a secret or an environment.
- **Config comes from `main`.** The workflow reads `smoke.conf` and the gate script from the default branch, not from the deployed commit. A change to either takes effect after merge, not on its own pull request.
- **There is no authenticated tier.** ProveIt has no signed-in surface to smoke-test, so `runtime-smoke-authed.yml` is not installed and no `smoke-authed` GitHub Environment is needed. If one is ever added, the credential belongs in that environment (restricted to `main`), never in a repository secret.

A run that says "PASS (partial)" or "NOT RUN" is not a clean pass: it names the tier that did not run. On preview deploys behind Vercel deployment protection the browser check reports NOT RUN, because the login screen is not the app.

---

## Project structure

```
web/
├── src/
│   ├── app/
│   │   ├── page.tsx              # Home — entry-point cards (no idea input)
│   │   ├── globals.css           # ProveIt vars mapped onto Roami tokens
│   │   ├── roami-tokens.css      # Vendored Roami Design System tokens
│   │   ├── layout.tsx            # Loads Playfair Display + Fira Code from fonts/
│   │   ├── fonts/                # Font files (latin subset) + their OFL licences
│   │   ├── fast/                 # /fast — Fast Check
│   │   ├── validate/             # /validate — Full Validation
│   │   ├── share/                # /share — public page for a shared score card
│   │   └── api/
│   │       ├── fast/             # POST /api/fast — single-shot
│   │       ├── chat/             # POST /api/chat — streaming conversation
│   │       └── share-card/       # GET /api/share-card — the score card picture
│   ├── components/
│   │   ├── home/ResumeSessionBanner.tsx     # Reads localStorage, offers resume
│   │   ├── fast/                            # FastPageContent + FastInput + FastStream
│   │   │                                    # + AssumptionCard + StreamingIndicator
│   │   └── validate/                        # ChatInterface + MessageList + UserMessage
│   │                                        # + AssistantMessage + StreamingText
│   │                                        # + ChatInput + PhaseIndicator
│   │                                        # + SearchingIndicator + ScorePanel
│   │                                        # + DownloadButton + FullBundlePointer
│   │                                        # + ShareScore
│   ├── hooks/                               # useStream + useSession
│   ├── lib/
│   │   ├── anthropic.ts          # Anthropic client (server-only guard)
│   │   ├── prompts.ts            # System prompts for both modes
│   │   ├── rate-limit.ts         # Upstash + in-memory limiter, getClientIp
│   │   ├── streaming.ts          # Line-based stream parser
│   │   ├── markdown.ts           # discovery.md generator for download
│   │   ├── session.ts            # localStorage CRUD
│   │   ├── share.ts              # Share details in the address, name tidying
│   │   ├── share-card.tsx        # Draws the score card picture
│   │   └── utils.ts              # getRelativeTime
│   ├── middleware.ts             # Origin guard for /api/*
│   └── types/index.ts            # All shared TypeScript interfaces
└── tests/                        # Unit + integration (230 tests)
```

For the long-form architecture, see [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## Architecture notes

A few non-obvious decisions worth knowing before touching the code:

**The Anthropic client is server-only.** `src/lib/anthropic.ts` imports the `server-only` package, which throws at build time if accidentally imported from a Client Component. Keep it that way — the API key must never reach the browser.

**Streaming uses `text/event-stream` but the body is not strict SSE.** Both API routes set `Content-Type: text/event-stream` plus `Cache-Control: no-transform` and `X-Accel-Buffering: no` to defend against CDN/proxy buffering. Structured events (phase changes, score updates, search-query echoes) are injected as `data: {...}` JSON lines mixed into the text stream. The client reads line-by-line — it does not use `EventSource`. The Vercel AI SDK (`useChat`) is intentionally excluded — it buffers responses before yielding, which breaks real-time streaming.

**Server is stateless. Client owns session state.** localStorage is the source of truth for Full Validation sessions. The client sends the full message history and current phase on every request. Fast Check results are intentionally ephemeral — not stored anywhere.

**Web search runs in Fast Check and in the research phase.** The `web_search_20250305` tool is sent with `max_uses: 6` for Fast Check, and with `max_uses: 12` in Full Validation when `phase === "research"`. The model is set in `src/lib/models.ts`. Research may run for up to 280 seconds (Fast Check 200, other phases 90). If Claude pauses a long run (`pause_turn`), the route sends the paused answer back so it carries on. If research fails, is stopped, or the page is reloaded, the session offers a **Run research** button. Anthropic SDK ≥ 0.50 delivers web-search invocations as `server_tool_use` content blocks (not `tool_use`); the route handler matches both shapes so the Searching indicator fires correctly.

**Rate limiting is built in — and Upstash is required for production.** `/api/chat` allows 5 requests per IP per 60s; `/api/fast` allows 10. The implementation uses Upstash Redis when the env vars are set, and falls back to an in-process sliding window when they are missing or a call to Upstash fails (look for `[rate-limit]` in the logs). The fallback is per-instance and resets on cold start — on Vercel's serverless runtime this means parallel requests across instances effectively bypass the limiter, so a single client can drain the Anthropic credit budget. Always provision Upstash before exposing the deployment to any audience beyond yourself.

**Daily spend ledger / circuit breaker (v3.3, complementary to rate limiting).** Per-IP rate limiting handles single-machine abuse. It does NOT stop viral distribution (1000 strangers from a Reddit link) or VPN-rotation. The spend ledger (`src/lib/spend-ledger.ts`) tracks estimated daily Anthropic spend at two layers (global and per-IP) and returns 503 when either ceiling is breached. Before a call, its cost is estimated (Fast = $0.15, chat without research = $0.05, chat in research phase = $0.50, brain_dump with web_search = $0.10). Afterwards both routes record the real cost, worked out from the tokens and searches Anthropic reports. If the answer was cut off first (the visitor left, a timeout, a dropped connection), they record the estimate, or what had visibly been used by then if that is more. Next's `after()` keeps the function running until that is saved.

One request also has its own limits, however often Claude pauses: `max_tokens` is shared across its turns, `max_uses` covers all of its searches (Anthropic counts earlier searches in a paused turn itself, so do not lower it between turns), and no new turn starts once the request has spent what was left of the day's budget. The ceilings are still soft: a request that is already running can go over by part of its own cost, and requests that arrive together can all pass the check.

Ceilings come from env (`DAILY_SPEND_CEILING_USD` default $5, `PER_IP_DAILY_CEILING_USD` default $1). Setting either to `0` turns AI calls off. A value that is blank, negative or not a plain number (such as `$2`) means the default. On Vercel a changed value applies from the next deployment. The ledger uses the same Upstash instance as the rate limiter. On Upstash errors it counts in memory, so the site stays up and the ceilings hold on each instance, but not across instances. Spend that could not be saved is added to the stored total by that instance's next successful write, and a stored total that is behind never lowers the count.

**Client IP detection trusts `x-real-ip` first, then the LAST entry of `x-forwarded-for`.** Never the first entry of `x-forwarded-for` — that's user-controlled and trivially spoofed. The last entry is the address Vercel's edge actually saw.

**Roami Design System.** The palette and typography are vendored from `@roami/design-system` v1.1.0 into `src/app/roami-tokens.css`. The existing ProveIt CSS variable names (`--bg-base`, `--text-primary`, `--color-accent`) are preserved and now resolve to Roami values, so component code is unchanged. Playfair Display is used for the wordmark and the home hero; system-ui for body and UI; Fira Code is reserved for genuinely technical content (search-query echoes, code blocks).

**Fonts are kept in the repo.** Playfair Display and Fira Code load through `next/font/local` from `src/app/fonts/`, so a build makes no request to Google Fonts. The files are the variable latin subsets that Google Fonts serves, under the SIL Open Font License (`*-OFL.txt`, next to the files). Characters outside the latin subset use the fallback fonts. Use the fonts through `--font-display` and `--font-mono`: `next/font/local` renames the families, so a literal `'Playfair Display'` in a style will not match. Don't switch back to `next/font/google`: its builds failed when Google returned a font URL format that Turbopack in Next 16.3.0 could not parse.

**Analytics and error tracking via PostHog.** Browser analytics, autocapture, page tracking, and client exception capture start only after the visitor opts in through the consent banner. The choice is kept in the browser, so they start by themselves on later page loads. Session replay is turned off in `src/lib/posthog.ts`, so changing the PostHog project's settings does not turn it on. Server-side errors and business events are disabled unless `POSTHOG_SERVER_ENABLED=true` is explicitly set. **PII discipline:** the user's idea text, chat content, and email addresses are not intentionally passed to PostHog; captures are restricted to route metadata, error type, and other non-content context. See the public [privacy notice](/privacy) for the data flow and consent controls. Source maps are uploaded automatically when the PostHog build credentials are present; maps are deleted from `.next/static` after upload.

---

## Relationship to the plugin

The plugin (`/proveit` in [Claude Code](https://claude.ai/download)) and this web app share methodology. As of v3.2 (2026-05-10), the methodology is **largely in sync** at the prompt layer; the plugin still leads on infrastructure-heavy phases.

**In sync (web app matches plugin v3.2 methodology):**
- **Phase 0 Intake** — Full Validation now opens with the context-type (new vs iteration) + prior-context (URLs / docs) intake. The model has limited web search access (3 uses) during `brain_dump` to fetch any URLs the user pastes.
- **Adaptive Fast Check** — Fast Check picks 3 from a 7-category catalog (Desirability, Viability, Competition, Distribution, Defensibility, AI Commoditization, Regulatory) per idea profile, instead of a hardcoded D/V/C default.
- **Framework anchoring** — discovery and findings prompts cite named expert anchors (Bob Moesta, Teresa Torres, Madhavan Ramanujam, Annie Duke, Sean Ellis, Marty Cagan, Shreyas Doshi, Dalton Caldwell).
- **Live Bets / kill criteria** — findings phase produces 3 critical bets the PM is making, each with a falsification test and pass criteria. Annie Duke / Shreyas Doshi pre-mortem framing applied.
- **Handoff guidance** — complete phase points at Claude Design, downstream engineering, and the plugin for full-depth validation.

**Plugin-only (still gated on the strategic product decision in #20):**
- Multi-agent Deep Dive swarm (10 parallel adversarial agents)
- Cross-Model Review via an independent OpenAI model (GPT-6.3 Astra by default)
- Wave 3 — Scenario & Experiment phase with paste-ready experiment artefacts
- Slide deck made in the session (Phase 8 Output 1)
- `spec.md` output, the first piece to build (Phase 8 Output 3)
- `design-brief.md` and `claude-design-prompts.md` (Phase 8 Outputs 4 + 5 — v3.5)
- Lenny's Podcast MCP integration (runtime PM expert priors)
- Calendar kill dates on bets (the web is single-session; no persistent date tracking yet)

The web app exists for evaluators and PMs without Claude Code installed. For full-depth validation including swarm + slide deck + spec + Claude Design handoff, run the plugin.

---

## License

MIT — see [LICENSE](../LICENSE).
