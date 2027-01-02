# ProveIt — Agent Instructions

ProveIt is a product validation tool for product managers. One agent, one skill, one loop.

## The Problem It Solves

Products don't fail at launch — they fail at the idea, when nobody checked if the problem was real, the market was big enough, or someone already tried and failed. ProveIt runs that check before the bet is made.

## What It Does

Takes a raw product idea through Desirability, Viability, and light Feasibility assessment using structured discovery and automated market research. Outputs a confidence score and a handoff bundle: `discovery.md`, `spec.md`, a slide deck, `design-brief.md` (synthesis any designer can read), and `claude-design-prompts.md` (four paste-ready prompt blocks pre-populated with the PM's evidence for use in Claude Design on claude.ai).

## Staying Current

The AI commoditization check asks whether the big AI companies will build an idea into their own products. ProveIt searches for the answer live, on the labs' own release notes and pricing pages, each time it runs the check, and gives a link and a date for each claim. It keeps no stored notes on AI news, so nothing needs refreshing. The scoring rules are in `agents/proveit.md`.

## How to Use

```
/proveit:proveit [your idea]
```

Or just `/proveit:proveit` to resume an existing session (reads `discovery.md`).

**Where to run it:** In the PM's own project directory (not inside `~/proveit/`). ProveIt creates `discovery.md` in the current working directory.

Or for a quick assumption check (10-15 min):

```
/proveit:proveit-fast [your idea]
```

Surfaces the 3 assumptions most likely to kill the idea, with research evidence. No full discovery loop, no slide deck.

```
/proveit:dashboard
```

Shows a comparison table of all validated ideas across your projects.

```
/proveit:retro
```

Records what happened with an idea — tracks prediction accuracy.

## Directory Structure

```
proveit/
├── agents/
│   └── proveit.md              # Core agent definition — 9 phases (0–6.7, 7–9), scoring, outputs
├── commands/
│   ├── proveit.md         # Skill entry point for /proveit
│   ├── proveit-fast.md    # Quick assumption check
│   ├── proveit-dashboard.md # Portfolio comparison view
│   └── proveit-retro.md   # Calibration retrospective
├── workflows/
│   └── swarm.js                    # Dynamic workflow: the Deep Dive swarm, run by name as proveit:swarm
├── scripts/
│   ├── openai-review.mjs           # Cross-model review (second-opinion model)
│   ├── swarm.workflow.test.mjs     # Free local test for the swarm (stubbed agents, no model calls)
│   └── check-docs-sync.sh          # Shared docs-sync gate logic (CI + commit hook)
├── docs/
│   └── design.md               # Design decisions and validation framework
└── .claude/settings.json     # Permissions config (Bash disabled by default)
```

## Agent

| Agent | Model | Purpose |
|-------|-------|---------|
| `@proveit` | Opus | Discovery, scoring, synthesis, outputs |

Research phases are delegated to Sonnet subagents for speed.

## MCP Tools Used

- **Firecrawl** — Competitor/market research (`firecrawl_search`, `firecrawl_scrape`, `firecrawl_agent`)
- **WebSearch/WebFetch** — Fallback web research

## Core Principles

- **One question at a time** — never overwhelm the PM
- **Evidence over opinion** — research backs every score
- **Honest assessment** — kill signals are flagged, not hidden
- **Persistence** — `discovery.md` survives across sessions
- **PM decides** — ProveIt presents evidence, never makes the go/kill call

## Keeping docs in sync with code — enforced

When you change `scripts/`, `agents/`, or `commands/` (the plugin) **or `web/src/` (the web app)**, update the docs that describe them: `README.md`, `CLAUDE.md`, `AGENTS.md`, `docs/`, or `web/README.md` (including the directory trees). This is **enforced**, not advisory:

- **CI gate** — `.github/workflows/docs-check.yml` flags any PR where code changed without a doc update (pure bash, no LLM, no token cost).
- **In-session reminder** — a `PreToolUse` hook in `.claude/settings.json` warns at commit time if code is staged without docs.
- **Override** — if a change genuinely needs no doc update (e.g. a pure bugfix), put `[no-docs]` in a commit message. The check then passes.

Shared logic lives in `scripts/check-docs-sync.sh`.

## Independent PR review

`.github/workflows/independent-review.yml` sends each changed file in a PR to an OpenAI model, because Claude wrote the code. It is a copy of the ShipIt factory's version, with one change: Markdown under `agents/` and `commands/` counts as code, since those prompts are the product.

- **Needs the repo secret `OPENAI_API_KEY`, and each push is a paid run.** Keep a monthly limit on that key.
- **Only an answer that ends with a `VERDICT:` line counts.** Anything else (no key, an outage, a blank reply) puts NOT REVIEWED at the top of the PR comment.
- **The check fails when it says NOT REVIEWED,** and the message says whether it looks like an outage and what to do. Nothing in a commit message skips it. In a long outage, setting the repo variable `SHIPIT_REVIEW_REQUIRED` to `false` makes it a warning on a green check.
- **Pictures and fonts (png, jpg, jpeg, gif, webp, ico, woff, woff2) and deleted binary files are named in the comment and stay green.** Any other binary file, such as a PDF, is red. A change of only docs and pictures is not sent, and neither is one under 10 lines of code. A prompt counts as code.
- **Tests:** `bash tests/independent-review.sh` runs the workflow's own script with the model stubbed. CI runs it, and any `scripts/*.test.mjs`, in the Script tests job.

It replaced a version that used GitHub Models, which GitHub retired. That one posted blank reviews and stayed green.

## The ShipIt factory

The ShipIt factory (a private repo) can build a change here from an approved spec and open the pull request. Only Claire can start one. `factory.config.json` tells it how to install, test and start the app, and which files it may never touch: the prompts in `agents/` and `commands/`, the workflows, the gate scripts, the database migrations and `web/next.config.ts`, which sets the security headers.

- **Its branches start with `factory/`.** `.github/workflows/factory-evidence.yml` checks them: the change stayed inside its plan, and its tests fail without the change and pass with it. On any other branch that check passes at once.
- **Each run leaves its spec in `.factory/<run>/`, and this repo is public.** Keep client names and unannounced plans out of a spec for this repo.
- **The evidence check reads its script and `factory.config.json` from `main`,** so a change to either takes effect after merge.
- **The start check only proves that the pages draw.** There is no Claude key in it, so nothing that needs an answer from Claude is tried.

## Security

This project commits NO Bash permission allows in `.claude/settings.json`. All Bash commands require explicit user approval. This is intentional — anyone who clones this repo should review and approve commands individually.
