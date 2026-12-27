# ProveIt — Design Document

**Version:** 3.14.1
**Date:** 2026-12-27
**Author:** Claire Donald

## Changelog

- **3.14.1 (2026-12-27):** ProveIt now has rules for reading a product's code. It fetches first and reads the main branch, not the copy on disk, and records which version it read. A fault found only by reading is called possible until the product or a test shows it. Success criteria that are already true are removed before `spec.md` is saved. Found by a real session that read a copy 78 commits behind and specified a fix that was already live.
- **3.14.0 (2026-12-27):** `spec.md` can now go straight into a build pipeline. It covers one piece of work instead of the whole product, with fixed headings (What, Why, Success Criteria, Decisions, Constraints, Out of Scope) and one testable criterion per line, tagged with what will prove it. A new `Handoff` line says `GO` or `NOT YET`, so an idea with untested bets isn't built by accident. The user can choose to build anyway, and the line records it. Every resume checks the line again.
- **3.13.0 (2026-12-27):** The Deep Dive prompts now have one home, `workflows/swarm.js`. The agent file held a second copy, and the two had drifted: nine of the ten prompts were shorter in the script. The script now has the full wording, plus what to do when the idea extends an existing product, and the fallback reads the prompts from it. The AI commoditization scoring rules moved to Step 5, where scores change, so they apply whichever way the Deep Dive ran. Added a one-line install. Removed six website planning documents from February, plus images, components and packages nothing used.
- **3.12.0 (2026-12-27):** Removed the AI news monitor, the frontier snapshot and the `frontier-scan` workflow. Only the AI commoditization check used them. That check now searches the labs' release notes and pricing pages live and must link and date each claim. Zones and thresholds are unchanged, but a zone's kill signal now needs a live source.
- **3.11.1 (2026-12-27):** Found by running a full session. `/proveit` and Fast Mode now read their instructions from the plugin's own folder; before, a session could pick up an older copy elsewhere on the computer. The deep dive script moved to `workflows/swarm.js`, where Claude Code can run it by name (`proveit:swarm`). It could not be started from `scripts/`, so the session wrote its own shorter version. The setup instructions no longer tell people to install the public Lenny's Podcast server, which has been shut down.
- **3.11.0 (2026-12-27):** ProveIt makes its own slide deck (`deck.html`, published as a private Claude artifact where the session can) and no longer uses Gamma. Intake asks existing products where they stand on product-market fit, and "the one next job" uses the answer as guidance, never as a score. Lenny's Podcast is optional in practice: sessions carry on when it is down. The second-opinion reviewer defaults to GPT-6.3 Astra. References to the retired ShipIt V4 and `/orchestrate` are gone. The plugin, package and this document now share one version number.
- **3.9.2 (2026-12-27):** Claude Design instructions updated. The separate claude.ai/design site closed on 2026-12-14 and designs now start inside Claude (Output > Design, or `/design` in Claude Code). Removed the old project types and the claim that `/design-sync` works in both directions.
- **3.9.1 (2026-12-26):** The frontier monitor now corrects the snapshot's main sections and keeps one open PR, instead of adding a change-log note in a new PR each run. Runs have a $5 cap. `scripts/frontier-monitor.mjs` updates the live agent and schedule in place and replaces `deploy-frontier-agent.ts`, `frontier-ma-deploy.mjs` and `frontier-ma-test.mjs`, which could create a second agent or schedule.
- **3.9.0 (2026-12-26)** — Kill-date check. `/proveit` now reads the `## Live bets` table on every resume and opens with any bet whose kill date has passed, records the result, and names the one next job. Live bets have a fixed table format (kill date, status, result) and now include the dated kill criteria. `/proveit:dashboard` gains a next-kill-date column that flags overdue ideas.
- **3.8.1 (2026-08-06)** — Frontier-scan Managed Agent deployed for real, and its docs corrected. The lightweight `frontier-scan` announcement monitor (`agents/frontier-scan-agent.md`, Sonnet 5) now runs on an actual Anthropic scheduled deployment (`depl_01Gpjjk7u7H8HJNDzgCDYtL4`, cron `0 5 1,15 * *` UTC, first run 2026-08-15), created via the new `scripts/frontier-ma-deploy.mjs` (with `scripts/frontier-ma-test.mjs` for manual on-demand test runs that force a draft PR). This is the **lightweight monitor**, not the swarm workflow (which still runs in-session on Max, no API cost). Superseded the never-built `.github/workflows/frontier-scan.yml` CI-cron idea (removed a stale reference to it from `agents/proveit.md`). Corrected `docs/managed-agent-setup.md` (it had the swarm's cost/agent-count figures, a false deploy date, and a "daily" schedule), and updated the CLAUDE.md / AGENTS.md / README directory trees and their "no scheduled automation" notes to reflect the deployed monitor (which does bill the API wallet). The snapshot itself was refreshed to v4 the same day by the dynamic workflow (PR #85).
- **3.8.0 (2026-07-09)** — BrandIt removed. The Brand Identity phase (Phase 7) and every BrandIt dependency are gone — the `~/brandit` companion repo no longer exists, so the phase was pointing at a dead script. Phases renumbered: Final Review 8→7, Outputs 9→8, Next Steps 10→9. ProveIt no longer produces `brand.md` / `brand-tokens.*` / logos; brand context now comes from `## Inherited assets` (existing sessions) or the proposed starter tokens in `design-brief.md` § Brand reference (new ideas), and logo exploration is Claude Design's "Logos" prompt. Pipeline references updated to ShipIt V4 (https://github.com/cla1redonald/shipit-v4).
- **3.7.0 (2026-06-08)** — Deep Dive swarm rebuilt as a **dynamic workflow** (`scripts/swarm.workflow.mjs`), applying the frontier-scan pattern to ProveIt's core: each confirmed angle argues (structured), an **independent skeptic verifies its evidence and sets a `verified_confidence`** (the self-grading fix the prose swarm lacked), and synthesis weights by verified — not self-rated — confidence. Code owns composition, the verify gate, and deterministic file rendering; the 10 angle prompts are ported verbatim. `full`/`lite` cost modes. Phase 5 now prefers the workflow with a **cost gate** before running and keeps the prose Task-tool swarm as a fallback for sessions without the Workflow tool. Also: the frontier-scan CI cron was dropped (it billed a pay-as-you-go API wallet) in favour of running the scan in-session on Max plus a cheap scheduled delta-watch routine.
- **3.6.0 (2026-06-08)** — AI-currency engine + cross-model review modernisation. ProveIt now keeps its own knowledge of the AI frontier current without anyone driving it: `docs/frontier-snapshot.md` is a dated, source-checked record of what the foundation-model layer can do today, regenerated by the `frontier-scan` **dynamic workflow** (`scripts/frontier-scan.workflow.mjs` — fan-out per lab → adversarial skeptic verifies every dated claim → synthesize → diff → flag agent-impacting shifts) and run biweekly by a scheduled GitHub Action that opens a PR (never edits the agent unattended). The AI-Commoditization swarm agent and Fast Mode now read the snapshot first, with a freshness guard. **Cross-model review de-staled:** `scripts/openai-review.mjs` moved off OpenAI o3 to the current OpenAI frontier (GPT-5.5 by default) and is now env-configurable (`PROVEIT_REVIEW_MODEL` / `PROVEIT_REVIEW_EFFORT`) with graceful fallback, so it tracks the frontier without code changes. Also fixed a corrupted `AGENTS.md` (find-replace mirror of `CLAUDE.md`).
- **3.5.0 (2026-05-10)** — Claude Design integration. Phase 9 gains two new outputs: `design-brief.md` (a synthesis document any designer can read without prior context — user flows, interaction patterns, design rationale drawn from the full validation) and `claude-design-prompts.md` (four paste-ready prompt blocks pre-populated with the PM's evidence, covering deck generation, wireframes, logo exploration, and social cards). Phase 10 closing message rewritten to surface the "Design systems" top-level tab on claude.ai/design and the "Handoff to Claude Code" Share-menu button. Bundle table updated to list seven artefacts. Phase 7 and Phase 10 boundary tables gain a logo-overlap paragraph: BrandIt produces one finished logo; Claude Design produces three exploratory directions; they compose rather than duplicate. ProveIt Web v3.5: `FullBundlePointer` component added to the `/validate` completion view, pointing users to the `/proveit` CLI for the full bundle. 230 tests passing.
- **3.2.0 (2026-05-10)** — Phase 0 Intake + context-type branching + Brand/Design/Gamma boundary. New first phase before Brain Dump that captures *context type* (new idea vs iteration on existing) and *prior context* (URLs, files, prior research the PM wants read first). Discovery, swarm framing, BrandIt offer, and Gamma deck branding all branch on context type. BrandIt is now genuinely conditional: skipped automatically when `contextType: existing`, with optional lightweight "extend" mode for sub-brands. Explicit boundary table documented in Phase 7 and Phase 10 separating BrandIt (brand system), Claude Design (UX/wireframes), and Gamma (stakeholder deck) — three with separate jobs to prevent drift. All swarm agents, the synthesis agent, the cross-model review, the pre-mortem, and Wave 3 now receive the prior-context payload from Phase 0 alongside `discovery.md`.
- **3.1.0 (2026-05-10)** — Swarm expansion and Wave 3. Three new swarm agents: Defensibility/Moat (promoted to **default**, anchored by Hamilton Helmer's *7 Powers*), AI Commoditization (conditional, fires for AI-touching ideas), Regulatory (conditional, fires for regulated categories). Swarm composition changed from opt-in (5 defaults + ask to add) to **opt-out** (6 defaults + 4 default-on-conditional = up to 10; PM sees the proposed lineup and can remove any before spawn). Adaptive Fast Check: replaced hardcoded Desirability/Viability/Competition with a 7-category catalog; ProveIt picks the 3 most-likely-to-kill for the specific idea profile and states the reasoning before researching. New **Phase 6.7 Wave 3 — Scenario & Experiment** (optional, offered after Phase 6.5): 3 future scenarios with explicit probability weights + production-ready experiment artefacts (landing page copy, interview scripts, pricing tests, technical spike specs). Customer Impact fold-in: retention/habit anchors added (Adriel Frederick, Albert Cheng, Nir Eyal — *Hooked*). Tech Feasibility fold-in: operations/unit-economics anchors added (Brian Tolkin, Ray Cao). 17 new named expert anchors added (total ~34 across the methodology).
- **3.0 (2026-05-09)** — Agent maturation pass. Added Phase 6.5 Pre-Mortem & Kill Criteria, Output 3 (`spec.md` PRD), claude.ai/design canvas handoff in Phase 10, and a menu-driven Deep Dive swarm (5 defaults + 2 conditional agents: GTM/Distribution and Pricing/Monetisation). Integrated [`lenny-mcp`](https://github.com/akshayvkt/lenny-mcp) so the agents and swarm subagents can pull current PM expert context from Lenny's Podcast at runtime. Embedded named frameworks (Annie Duke, Bob Moesta, Teresa Torres, Madhavan Ramanujam, April Dunford, Dalton Caldwell, etc.) directly into agent prompts as durable structure.
- **2.0 (2026-03-15)** — Phase restructure (named phases, seamless pipeline), in-session BrandIt, Cross-Model Review (o3) checkpoints, Portfolio Dashboard, Calibration Retro, Research Steering.

## What is ProveIt?

ProveIt is a Claude Code plugin that helps product managers validate ideas before committing technical resources. It takes a raw idea through Desirability (do users want it?), Viability (can it be a business?), and light Feasibility (how big is the build?) — then produces a structured handoff bundle (slide deck + PRD spec + validation playbook + design brief and paste-ready design prompts) so engineering, design, and stakeholders each get the artefact they actually need.

**Tagline:** "ProveIt first, then build it."

## The Problem

PMs have ideas but no structured way to validate them before pulling in engineers. They either:
- Skip validation and jump to building (waste)
- Do ad-hoc research that's inconsistent and gets lost
- Write PRDs based on assumptions, not evidence

## Core Loop

ProveIt runs one iterative loop. It is NOT linear — it cycles until confidence is high enough.

```
★ Intake (Phase 0) ← NEW: context type + prior context
       ↓
Brain Dump → Discovery → Research → Findings Review
                                                      ↓
                                              Deep Dive (optional)
                                                      ↓
                                              ★ Cross-Model Review (post-deep-dive)
                                                      ↓
                                              ★ Pre-Mortem & Kill Criteria  ← Phase 6.5
                                                      ↓
                                              ★ Wave 3 — Scenario & Experiment (optional)  ← Phase 6.7
                                                      ↓
                                              Confidence high enough?
                                               No → back to Discovery
                                              Yes → ★ Final Review (pre-output)
                                                      ↓
                                              Outputs:
                                              - Slide deck (stakeholder conversation)
                                              - Validation Playbook (in discovery.md)
                                              - spec.md (the first piece to build)
                                              - design-brief.md (designer handoff)
                                              - claude-design-prompts.md (4 paste-ready Claude Design prompts)
                                                      ↓
                                              Next Steps (non-overlapping):
                                              - spec.md in Claude Code to build
                                              - Claude Design for UX flows
                                              - share deck / hand spec to engineering
```

### 0. Intake (added v3.2 — runs once, before Brain Dump)

Phase 0 captures two things that make every subsequent phase sharper, in ~3 minutes / 3 questions:

1. **Context type** — "new business / product idea, or iteration on something existing?" The answer branches the whole flow:
   - `new` → standard flow
   - `existing` → ask for the parent product/brand URL, fetch it, ask where it stands on product-market fit (levels 0 to 4, guidance only), reuse the inherited brand in the slide deck, shift swarm framing to inheritance, surface cannibalisation/internal-politics/why-now-not-3-months-ago in Discovery

2. **Prior context** — "Anything I should read before we start? URLs, files, prior research, competitor sites, an old PRD?" ProveIt fetches each (Firecrawl / WebFetch / Read), summarises in 2-3 bullets, and writes them to `discovery.md` under a new `## Prior context` section. This summary becomes part of the input passed to all subsequent phases AND all swarm agents.

3. **Where it lives** *(existing only)* — production URL or app store link, fetched and analysed as the *starting position* for the iteration framing.

Outputs: three new sections at the top of `discovery.md` — `## Context type`, `## Prior context`, `## Inherited assets` (existing only). These get passed to all swarm agents alongside the rest of `discovery.md`.

Constraint: Phase 0 must not exceed 5 minutes. If you're at 5 minutes still in intake, move on. Don't drift into Discovery.

### 1. Brain Dump (runs once)

Casual, conversational extraction. Get the raw idea out fast. 5-6 open questions max.

Goal: capture the emotional intent and raw concept before structure kicks in. PMs often lose the spark in frameworks — this preserves it.

Questions:
- "What's the idea? Just tell me."
- "What made you think of this?"
- "Who's it for?"
- "What do they do today instead?"
- "Why now?"

After: summarise back in 2-3 sentences, confirm understanding.

### 2. Discovery (loops)

Targeted questions across three lenses. ProveIt checks what the brain dump already covered and fills gaps.

**Frameworks this phase applies** (added v3.0):

The 14 questions sit on top of named frameworks. When you reach for a question, reach for the framework underneath it; pull supporting context from Lenny's archive when you need a sharper lens.

| Lens | Frameworks | Lenny search seeds |
|------|------------|---------------------|
| Desirability | Bob Moesta (JTBD, switching forces, "Bitchin' ain't switchin'"), Teresa Torres (continuous discovery, opportunity solution tree), Marty Cagan (discovery vs delivery), Ravi Mehta (ICP scorecard) | "switching forces", "jobs to be done", "continuous discovery", "ICP" |
| Viability | Madhavan Ramanujam (Monetizing Innovation — discover WTP before building, don't anchor low especially with AI), Marc Andreessen ("market is the most important thing"), Sean Ellis (PMF survey 40% bar), Shreyas Doshi (pre-mortem in question form) | "willingness to pay", "monetizing innovation", "PMF survey", "pricing strategy" |
| Feasibility (light) | Marty Cagan (feasibility as a discovery risk, not a spec request) | "build vs buy", "technical feasibility" |

**Desirability (User lens)**

| # | Question | Reveals |
|---|----------|---------|
| 1 | "Who specifically has this problem? Describe a real person." | Concrete user vs vague segment |
| 2 | "What do they do today to solve this? Walk me through it." | Current workaround = real competitor |
| 3 | "What's painful about how they do it today?" | Actual pain vs assumed pain |
| 4 | "How painful? Do they complain, or actually try to fix it?" | Stated frustration vs switching behaviour |
| 5 | "If your solution existed tomorrow, what would they stop using?" | Displacement thinking (Bob Moesta) |
| 6 | "How would they find out it exists?" | Distribution signal |

**Viability (Business lens)**

| # | Question | Reveals |
|---|----------|---------|
| 7 | "Would someone pay for this? Who, and roughly how much?" | Willingness to pay |
| 8 | "How would the money work? Subscription, one-time, freemium?" | Business model shape |
| 9 | "How big is this market? Thousands or millions?" | Gut-check sizing |
| 10 | "What would make this a terrible business even if people loved it?" | Pre-mortem (Shreyas Doshi) |
| 11 | "Is anyone already making money solving this?" | Market existence signal |

**Feasibility (Technical lens — light touch)**

| # | Question | Reveals |
|---|----------|---------|
| 12 | "Does this need to connect to anything? APIs, hardware, other systems?" | Integration complexity |
| 13 | "Does this need real-time anything? Live data, collaboration, notifications?" | Architecture complexity |
| 14 | "Is there anything here that feels technically hard or uncertain?" | PM's own intuition on risk |

**Flow:**
- Don't fire all 14 in order
- Check what brain dump already answered
- Identify biggest gaps — if desirability is strong but viability is blank, go there
- Ask 2-3 questions, pause, reflect back
- Update confidence score after each mini-round
- Move to research when enough context to search effectively (usually ~8 questions total)
- Never more than 15 minutes of questions before research starts
- Research is conditional: if the PM's own answers clearly indicate no real problem and no viable business (Desirability and Viability both at 1–2 with no countervailing signal), skip research and transition directly to findings with a plain explanation. Default: run research.

### 3. Research (loops)

ProveIt goes autonomous. PM waits. Delegates to a Sonnet subagent running three parallel tracks. **Minimum 3 searches per track, 9 searches total.** Do not write the findings summary until all three tracks are complete.

**Track 1: Competitor Landscape**
- Existing products (Product Hunt, app stores, SaaS directories)
- Open source alternatives (GitHub)
- Failed attempts — the graveyard (tarpit detection)
- Tools: `firecrawl_search`, `firecrawl_scrape`, `WebSearch`

**Track 2: Market Evidence**
- Real people expressing this pain (Reddit, HN, Twitter, forums)
- "I wish...", "I built...", "why isn't there..." patterns
- Industry articles about the problem space
- Evidence of switching behaviour
- Tools: `firecrawl_search`, `firecrawl_agent`, `WebSearch`

**Track 3: Viability Signals**
- Competitor pricing
- Market size estimates
- Adjacent market signals
- Investor activity (recent funding = validation)
- Tools: `firecrawl_search`, `firecrawl_extract`, `WebSearch`

Output writes to `research-N.md` (N = existing file count + 1). Never overwrites prior rounds.

**Output per competitor/finding:**
```
[Product Name]
What it does — 1-2 sentences
Overlap — High/Medium/Low
Gap — what's missing that your idea fills
Learn — patterns to steal
Status — Active/Dead/Funded/Free
```

### 4. Findings Review (loops)

Present structured summary with updated confidence scores:

```
Desirability: 6 → 8/10 (strong pain signals on Reddit, 3 active competitors = validated market)
Viability:    4 → 5/10 (competitors exist but only 1 charges, unclear willingness to pay)
Feasibility:  7/10     (no change — needs technical review)
```

**Kill Signals (flag clearly, don't decide for PM):**
- Tarpit detected — 5+ failed startups in this exact space
- Saturated market — 10+ active competitors, no clear gap
- Zero switching evidence — people complain but nobody changes
- No willingness to pay — competitors all free, no paid tier succeeds

Message: "Here's what the evidence shows. The bar for pursuing this just got higher. Here's what would need to be true for this to work despite these signals."

**What happens next — PM decides:**
- Scores high enough → offer Deep Dive, then outputs
- Gaps remain → ProveIt asks targeted follow-up questions, then researches again
- Kill signal → Present evidence honestly, offer Deep Dive to pressure-test it, PM decides
- PM has new info → Incorporate, re-score
- PM wants to stop → Everything saved, resume anytime

### 5. Deep Dive (optional — offered after every Findings Review)

After every findings review, ProveIt offers to go deeper. It reads the actual findings and identifies the sharpest unresolved question, then confirms with the PM before running.

**Deep Dive question:** Crafted by ProveIt (Opus) from real findings — not the raw idea. Examples:
- "Given Swagup dominates enterprise, is there a real SMB gap?"
- "Is the stated pain strong enough to drive switching, or is this a tarpit?"

**Opt-out swarm composition (v3.1)** — up to 10 angles. ProveIt states the proposed full set with per-agent reasoning before it runs; the PM can remove any. Default is thorough — trimming is opt-out, not opt-in.

**Run as a dynamic workflow (v3.7)** — the confirmed composition runs through `workflows/swarm.js`: each angle argues (structured), an **independent skeptic verifies that angle's evidence** and sets a `verified_confidence` (so no angle grades its own homework), and synthesis weights by *verified* — not self-rated — confidence. Code enforces completeness (every confirmed angle runs) and determinism. A prose Task-tool spawn is kept as a fallback for sessions without the Workflow tool. The implementation lives in `workflows/swarm.js`.

**Anything nobody checked is marked, and never counts as verified.** An angle counts as verified only if its skeptic returned a score and checked at least one of its claims. Otherwise its file reads NOT VERIFIED, with the self-rating labelled as a self-rating. Claims the skeptic skipped read "not checked", and so do claims whose check does not match on both number and text, or that got two different answers. An angle that returns no argument is named as missing. The synthesis prompt gets both lists, code prints them at the top of the synthesis file, and the workflow returns them as `notVerified` and `didNotReturn`. The prose fallback has no skeptic, so every angle there is NOT VERIFIED. `node --test scripts/swarm.workflow.test.mjs` covers this with stubbed agents, at no cost.

| Agent | File | Mandate | Tier | Anchored by |
|-------|------|---------|------|-------------|
| Market Bull | `swarm-N-market-bull.md` | Strongest case for opportunity | Default | Sean Ellis (PMF survey), Reid Hoffman (network effects), Brian Chesky (founder mode) |
| Market Bear | `swarm-N-market-bear.md` | Strongest case for failure | Default | Dalton Caldwell (tarpit), Shreyas Doshi (anti-patterns), Marc Andreessen (market quality) |
| Customer Impact | `swarm-N-customer-impact.md` | Pure user perspective, incl. retention/habit | Default | Bob Moesta (JTBD), Teresa Torres (continuous discovery), Marty Cagan, Ravi Mehta (ICP), Adriel Frederick (retention), Albert Cheng (habit), Nir Eyal (*Hooked*) |
| Technical Feasibility | `swarm-N-technical.md` | What's actually buildable, incl. ops/unit economics | Default | Marty Cagan (feasibility as risk), Ravi Mehta, Brian Tolkin (ops-heavy economics), Ray Cao (service-heavy unit economics) |
| Devil's Advocate | `swarm-N-devils-advocate.md` | Challenges conventional wisdom | Default | Annie Duke (thinking in bets), Shreyas Doshi (levels of strategy), Marty Cagan (death by features) |
| **Defensibility / Moat** | `swarm-N-defensibility.md` | Why won't this be copied? — 7 Powers mapping | **Default (NEW v3.1)** | Hamilton Helmer (*7 Powers*), Brian Balfour (4-step defensibility cycle), Peter Deng (data flywheels), Dan Hockenmaier (marketplace defensibility), Reid Hoffman (network effects) |
| GTM / Distribution | `swarm-N-gtm.md` | How does this get found and adopted? | Default-on-conditional — skip if captive audience | April Dunford (positioning), Brian Balfour / Elena Verna (growth loops), Bangaly Kaba (adjacent users), Kyle Poyar (PLG) |
| Pricing / Monetisation | `swarm-N-pricing.md` | Pricing model, WTP, free-vs-paid line, unit economics | Default-on-conditional — skip if pricing well-understood | Madhavan Ramanujam (*Monetizing Innovation*), Patrick Campbell, Kyle Poyar |
| **AI Commoditization** | `swarm-N-ai-commoditization.md` | Will foundation models ship this as a default in 12 months? | **Default-on-conditional — skip if zero AI surface (NEW v3.1)** | Ben Horowitz (strategic AI), Chip Huyen (*Designing Machine Learning Systems*), Claire Vo (AI products), Mike Krieger, Dan Hockenmaier (AI economics) |
| **Regulatory** | `swarm-N-regulatory.md` | Compliance cost, timeline, and enforcement risk | **Default-on-conditional — skip if clearly unregulated (NEW v3.1)** | Geoffrey Moore (*Crossing the Chasm*), Hilary Gridley (regulated industries), David Singleton (regulated platforms) |

**When to include conditional agents:**
- **GTM:** consumer-facing, or discovery surfaced "how would they find it?" as weak, or distribution is the differentiator in a crowded landscape
- **Pricing:** PM is grappling with free vs paid, or Viability < 6, or category has non-obvious price anchors
- **AI Commoditization:** idea has any AI surface — AI-powered product, AI feature, AI-enabled workflow
- **Regulatory:** idea touches health, finance, kids' content, data privacy, employment, lending, or education accreditation

Defensibility runs by default for every idea — "why won't this be copied?" is a universal question. The mandatory output includes a "## 7 Powers Mapping" table.

Each agent receives the full `discovery.md` + latest `research-N.md` as context — arguing against real findings, not a blank slate. Each agent prompt embeds named frameworks plus suggested `mcp__lenny-transcripts__search_transcripts` queries so they pull current expert priors during research.

**Synthesis agent** then reads all up to 10 + prior research → writes `swarm-N-synthesis.md` with:
- Executive summary with confidence-weighted recommendation
- Direct contradictions between agents, with resolution
- Bias check (absolute claims, echo chambers, missing angles)
- Score impact (Desirability/Viability/Feasibility delta)
- Next steps

ProveIt (Opus) reads the synthesis and updates confidence scores in `discovery.md`.

**Round numbering:** N = existing swarm synthesis file count + 1. Never overwrites prior swarms.

### 6.5. Pre-Mortem & Kill Criteria

The cross-model review catches single-model bias. The pre-mortem catches **the founder's own bias** — the things they're not asking because they want the answer to be yes. This phase produces falsifiable kill criteria so the PM has a real stop condition, not just a wish-list of "things to validate".

**Anchored by:**
- **Annie Duke (Thinking in Bets / Quit)** — every "go" decision is a bet under uncertainty. Most people quit too late, not too early.
- **Shreyas Doshi** — pre-mortem framework, distinguishing inevitable failures (idea is wrong) from avoidable ones (execution would be).
- **Sean Ellis** — at least one kill criterion is the 40% "very disappointed" PMF threshold.
- **Marty Cagan** — death by features as the most common quiet failure mode.

**Output:** `pre-mortem-N.md` containing:
- The story of how it failed (12-month past-tense narrative)
- The 3 critical bets the PM is making, each with a falsification test, pass criteria, and a calendar kill date
- Failure modes ranked by likelihood × severity, with detection signals and Lenny references
- Kill criteria (operational stop conditions) + the inverse "we keep going if" list
- Confidence score impact

`pre-mortem-N.md` adds a new "Live bets" section to `discovery.md` that the PM can glance at any time to see what they're committing to monitor.

### 6.7. Wave 3 — Scenario Planning & Experiment Design (added v3.1, optional)

Offered after Phase 6.5 Pre-Mortem. The first three waves of ProveIt are about *gathering evidence* (Discovery → Research → Swarm). Wave 3 is about *acting on it*.

Wave 3 produces two things that the Validation Playbook in `discovery.md` does not: explicit probability-weighted scenarios (so the PM is reasoning about futures, not just risks), and actual experiment artefacts the PM can paste and run — not descriptions of experiments.

**Anchored by:**
- **Annie Duke — *Thinking in Bets*** — probabilistic decision-making. Probabilities must sum to 100. "What's your honest probability on each?" forces the discipline.
- **Camille Fournier** — scenario planning in engineering orgs.
- **Mike Krieger** — AI product scenario thinking.
- **Lane Shackleton** — experiment design.
- **Teresa Torres** — assumption-test design (continuous discovery).
- **Sean Ellis** — PMF survey instrument; the actual survey copy is a Wave 3 artefact.

**Output:** `scenarios-N.md` containing:

1. **Three plausible futures (12-month horizon):** Best case / Expected case / Kill case — each with a 2-3 sentence specific scenario (named market/competitor/user moves), an explicit probability weight (must sum to 100), projected confidence scores at year end, and the one bet from `pre-mortem-N.md` that has to come right.

2. **Decision quality assessment:** Expected value of proceeding, worst-case downside in Scenario C, asymmetric upside check (is upside ≥ 10x downside?).

3. **Experiment artefacts:** For each of the 3 critical bets from the pre-mortem, a production-ready artefact — landing page copy to paste into Webflow, interview script with 8-12 ordered questions, pricing-test page copy, or technical spike spec. Not a template. Not "draft a landing page based on this brief." The actual copy.

4. **Sequencing table:** Order experiments by information-value-per-cost. Cheap-and-high-info first.

**Critical property:** Wave 3 artefacts are *real strings*, not instructions. The PM should be able to copy a landing-page block out of `scenarios-N.md` and ship it. If Wave 3 produces "draft a landing page based on this brief" — the prompt failed.

### 6 & 7. Cross-Model Review (independent OpenAI model)

ProveIt sends its synthesis to an independent OpenAI frontier model — GPT-6.3 Astra by default — for review. The reviewer is deliberately a *different lab* than ProveIt's own Claude: different training data and failure modes are what make the second opinion worth anything. It checks for gaps, bias, logical leaps, and contradictions. Runs at two checkpoints:

- **Phase 6 (post-deep-dive):** Reviews `swarm-N-synthesis.md` + `discovery.md` after the Deep Dive, before scores are updated.
- **Phase 7 (pre-output):** Reviews all files before making the slide deck. Fires even if the Deep Dive was skipped.

Results are shown transparently to the PM. CRITICAL findings are incorporated into scores. NOTABLE findings are presented for PM judgement.

**Script:** `scripts/openai-review.mjs` — reads markdown from stdin, sends to the reviewer with high reasoning effort, returns structured review. The model and effort are env-configurable (`PROVEIT_REVIEW_MODEL` / `PROVEIT_REVIEW_EFFORT`) so the default can track the current frontier without code changes.

**Prerequisite:** `OPENAI_API_KEY` — loaded from a `.env` file (project dir or `~/proveit/.env`) or the shell environment. Gracefully skipped if not set.

**Output:** `review-N.md` files in the project directory (covered by `.gitignore`).

Design/deck boundary — two outputs with non-overlapping outputs:

| Tool | Produces | Does NOT produce | When |
|------|----------|------------------|------|
| **Claude Design** (inside Claude) | Product UX: wireframes, user flows, screens, interaction states, exploratory logo directions. Uses brand tokens as input. | Engineering spec, marketing copy | Phase 9 next-step — manual handoff |
| **`deck.html`** (made by ProveIt) | Stakeholder DECK: slides for leadership / funding / team. Uses brand for visual cohesion. | UX, engineering spec, brand identity, executable artefacts | Phase 8 Output 1 |

The boundary is enforced in the relevant phase prompts: Claude Design handoff prompts pass the existing brand tokens as input (from `## Inherited assets` or the proposed tokens in `design-brief.md`); the slide deck must not contain UX or engineering spec.

### 8. Outputs (runs once, when ready)

The handoff is a bundle, not a single artefact. Different audiences need different things — the deck is for the leadership conversation, the spec is for the ticket queue, the design brief is for the designer, and the playbook is for the PM's own next moves.

**1. Slide deck, `deck.html` (stakeholder / leadership deck)**

One self-contained HTML file written by ProveIt, with a proveit.tools footer on every slide. Published as a private Claude artifact when the session has a tool for that; otherwise the file is the deliverable.

ProveIt reads `discovery.md`, all `research-*.md`, all `swarm-*-synthesis.md`, and the latest `pre-mortem-N.md` before generating.

Slides:
1. The Problem — who has it, how painful, evidence
2. Market Landscape — competitors, gaps, positioning
3. The Opportunity — what's different about this approach
4. Target User — persona, JTBD, current workaround
5. Business Model — how money works, market size
6. What to Build — high-level concept (NOT technical spec)
7. Size & Complexity — T-shirt size, key technical risks
8. Remaining Unknowns + Live Bets — what still needs validation, kill criteria from pre-mortem
9. Recommended Next Steps — validation playbook summary

**2. Validation Playbook (written to discovery.md)**

Practical experiments tied to remaining unknowns:
- "Viability is 7/10 — run a landing page test with pricing to test willingness to pay"
- "Desirability is 8/10 but forum-based — do 5 user interviews to confirm"
- "Feasibility is 6/10 — get a technical spike on the real-time sync before committing"

For ideas that ran Wave 3: the playbook references `scenarios-N.md` for the ready-to-run artefacts.

**3. Spec (`spec.md`)**

Engineers don't read decks. The spec is for whoever builds it: a team, Claude Code, or an automated build pipeline. It covers the smallest piece a user would notice that tests the most important open bet.

- **`Handoff` line:** `GO`, or `NOT YET` and what is missing. The rules are in `agents/proveit.md`, Phase 8 Output 3. The PM can choose to build anyway, and the line records it.
- **What, Why, Success Criteria, Decisions, Constraints, Out of Scope:** the parts a builder works from. The headings are fixed and each criterion is one line with an id and one tag (`unit`, `e2e`, `eval`, `manual`), so a tool can read them.
- **Later pieces, Target user, Success metrics, Live bets, Size and technical risks, References:** the evidence, kept in the same file. Success metrics come from the kill criteria in `pre-mortem-N.md`.

ProveIt doesn't read the target code. Whoever builds it checks that no criterion is already true.

**4. Design Brief (`design-brief.md`)**

A synthesis document any designer can read without prior context. Written from the full validation — user flows, interaction patterns, key screens, and design rationale drawn from discovery and swarm findings. Input for the Claude Design canvas session.

**5. Claude Design Prompts (`claude-design-prompts.md`)**

Four paste-ready prompt blocks pre-populated with the PM's evidence from the session:
- **Deck prompt** — for a designed version of the deck
- **Wireframes prompt** — for the main user flows, with interaction states
- **Logo exploration prompt** — three exploratory directions with rationale
- **Social cards prompt** — for launch or stakeholder sharing

Each block is a complete Claude prompt. The PM pastes it into a Claude conversation with Output > Design selected and starts from evidence, not a blank brief.

### 9. Next Steps

ProveIt presents a clean closing with multiple parallel handoff paths:

- **Build it** — open the target repo in Claude Code, have it read `spec.md`, check it against the code and write a plan for approval.
- **Hand to engineering directly** — `spec.md` drops into Linear/Jira/Notion. Deck is for leadership.
- **Hand to design (Claude Design)** — paste one of the four prompt blocks from `claude-design-prompts.md` into a Claude conversation with Output > Design selected. "Hand off to Claude Code", in the menu under a design's name, passes a design to a codebase. The `design-brief.md` provides the full context layer for any human designer receiving the work.
- **Share the deck** — `deck.html`, or its artifact link, for stakeholders.
- **Keep validating** — loop back if confidence isn't high enough yet.

**Logos:** ProveIt doesn't produce logos. Claude Design's "Logos" prompt generates three *exploratory* directions with rationale — the way to explore before committing to one, or to produce social-card variants.

This is a handoff, not an invocation — downstream tools run in their own sessions.

---

## File Structure

ProveIt writes separate files per research phase. `discovery.md` is the index — it stays lightweight throughout.

```
[project-dir]/
├── discovery.md                       # Index: scores, brain dump, Q&A, Live Bets, file references
├── research-1.md                      # Standard research round 1
├── research-2.md                      # Standard research round 2 (if looped)
├── swarm-1-market-bull.md             # Default swarm agents (6)
├── swarm-1-market-bear.md
├── swarm-1-customer-impact.md
├── swarm-1-technical.md
├── swarm-1-devils-advocate.md
├── swarm-1-defensibility.md           # NEW default (v3.1) — Hamilton Helmer 7 Powers
├── swarm-1-gtm.md                     # Default-on-conditional agents (4)
├── swarm-1-pricing.md
├── swarm-1-ai-commoditization.md      # NEW conditional (v3.1) — AI surface ideas
├── swarm-1-regulatory.md              # NEW conditional (v3.1) — regulated categories
├── swarm-1-synthesis.md               # Main swarm deliverable
├── pre-mortem-1.md                    # Phase 6.5 — falsifiable kill criteria
├── scenarios-1.md                     # NEW Phase 6.7 — Wave 3 scenarios + experiment artefacts
├── deck.html                          # Slide deck (Phase 8)
├── review-1.md                        # Cross-model review (independent OpenAI model, GPT-6.3 Astra by default)
├── spec.md                            # The first piece to build, with checkable criteria
├── design-brief.md                    # Designer handoff — user flows, interaction patterns, rationale (NEW v3.5)
└── claude-design-prompts.md           # 4 paste-ready Claude Design prompt blocks (NEW v3.5)
```

All files are standalone markdown — shareable, pasteable, no dependencies. None are committed to git (covered by `.gitignore`).

### discovery.md template

```markdown
# ProveIt: [Idea Name]
Generated: [date]
Last updated: [date]

## Confidence Score
Desirability: X/10 | Viability: X/10 | Feasibility: X/10
Status: [Researching / Needs more discovery / Ready for handoff / Kill signal]

## Idea (Brain Dump)
[Raw capture from Brain Dump]

## Discovery
### Desirability
- Target user: ...
- Current workaround: ...
- Pain level: ...
- Who they'd fire: ...
- Distribution: ...

### Viability
- Willingness to pay: ...
- Business model: ...
- Market size (gut): ...
- Biggest business risk: ...

### Feasibility
- Key integrations: ...
- Real-time needs: ...
- T-shirt size: ...

## Research Files
- research-1.md — [one-line summary] ([date])
- swarm-1-synthesis.md — Deep dive: [question] ([date])

## Kill Signals
[Any triggered, with evidence. Or "None detected."]

## Recommendation
[Go / Kill / Pivot — with reasoning]

## Validation Playbook
- [ ] [Experiment 1 — what it tests, how to run it]
- [ ] [Experiment 2]

## Slide deck
[Link to generated presentation, or "Not yet generated"]
```

**Session resume:** ProveIt's first move in any session is to check if `discovery.md` exists. If yes, read it, Glob for `research-*.md` and `swarm-*-synthesis.md`, run the kill-date check against the `## Live bets` table (overdue bets are the opening question), summarise where things stand, and name the one next job. A kill date nobody revisits is the quiet extension the pre-mortem is meant to prevent. The check never decides for the PM: it asks, records the answer, and keeps a visible trail when a date moves.

---

## Model Strategy

| Phase | Model | Why |
|-------|-------|-----|
| Brain Dump | Opus | Reads between the lines, catches what PM isn't saying |
| Discovery | Opus | Confidence scoring requires judgement |
| Research | Sonnet (subagent) | Heavy tool use, structured output, speed |
| Findings Review | Opus | Synthesising messy research into clear signal |
| Deep Dive question crafting | Opus | Identifying the sharpest gap from real findings |
| Up to 10 Deep Dive agents (opt-out) | Sonnet (parallel subagents) | Parallel, cost-efficient, tool-heavy |
| Deep Dive Synthesis | Sonnet (subagent) | Reads and resolves the swarm output |
| Pre-Mortem & Kill Criteria | Opus | Judgement-heavy — surfacing founder bias, falsification design, calendar kill dates |
| Wave 3 — Scenario & Experiment | Opus | Probabilistic framing + writing production-ready artefacts requires judgement |
| Slide deck | Opus (main session) | Structured output from synthesised content |
| Validation Playbook | Opus | Creative + strategic, connecting gaps to experiments |
| spec.md generation | Opus | Translating synthesis into engineering-ready structure |
| Next Steps | Opus | Simple — presenting options |

Single ProveIt agent runs on Opus. All subagents explicitly use `model: "sonnet"`.

---

## Plugin Structure

```
proveit/
├── .claude-plugin/
│   ├── plugin.json          # Plugin manifest
│   └── marketplace.json     # Local marketplace config
├── agents/
│   └── proveit.md           # Main ProveIt agent (Opus)
├── commands/
│   ├── proveit.md           # /proveit:proveit — entry point
│   ├── proveit-fast.md      # /proveit:proveit-fast — quick assumption check (adaptive 7-category catalog)
│   ├── proveit-dashboard.md # /proveit:proveit-dashboard — portfolio comparison
│   └── proveit-retro.md     # /proveit:proveit-retro — calibration retrospective
├── docs/
│   ├── design.md            # This file
│   └── specs/               # Dated implementation specs
├── .claude/
│   └── settings.json        # Permissions config (Bash disabled by default)
├── workflows/
│   └── swarm.js             # Deep Dive swarm and the only copy of its prompts
├── scripts/
│   └── openai-review.mjs     # Cross-model review via an independent OpenAI model (GPT-6.3 Astra by default)
├── package.json               # Dependencies (openai)
├── .gitignore               # Excludes all generated research files
├── setup.sh                 # Automated installation
├── README.md                # User-facing docs
└── CLAUDE.md                # Agent instructions
```

---

## MCP Tools Required

| Tool | Used For |
|------|----------|
| `WebSearch` | Quick market searches, trend discovery |
| `WebFetch` | Fallback for page content |
| `firecrawl_search` | Deep web search with scraped results |
| `firecrawl_scrape` | Competitor site analysis |
| `firecrawl_agent` | Autonomous multi-source research |
| `mcp__lenny-transcripts__search_transcripts` | Search 284 episodes of Lenny's Podcast for current PM expert priors (added v3.0) |
| `mcp__lenny-transcripts__get_episode` | Pull full transcript for a specific guest (added v3.0) |
| `mcp__lenny-transcripts__list_episodes` | List all available episodes / guests (added v3.0) |
| `openai` (npm) | Cross-model review — independent bias/gap check via an OpenAI model (GPT-6.3 Astra by default) |

Firecrawl, Lenny, and OpenAI are all optional — ProveIt degrades gracefully without them. The public server (`lenny-mcp.onrender.com`) has been shut down by its owner (checked 2026-12-27; reported in October). To use it, run your own copy and connect it as `lenny-transcripts`. Source: [akshayvkt/lenny-mcp](https://github.com/akshayvkt/lenny-mcp).

---

## Setup / Onboarding

```bash
git clone https://github.com/cla1redonald/proveit.git ~/proveit
cd ~/proveit
./setup.sh
```

`setup.sh`:
1. Checks prerequisites (claude, node, jq)
2. Merges plugin config into `~/.claude/settings.json`
3. Verifies installation
4. Prints quick-start instructions

To uninstall: `./setup.sh --uninstall`

---

## What This Is NOT

- Not a project management tool
- Not a technical architecture tool
- Not a UX/visual design tool (it hands off to the claude.ai design canvas; design specifics live there)
- Not a replacement for talking to real users
- Not a decision-maker — it presents evidence, the PM decides

---

## Scope

**In:**
- Single-user (one PM, one idea per session)
- Core discovery loop (12 named phases including Phase 6.5 Pre-Mortem and Phase 6.7 Wave 3)
- Optional Deep Dive (Phase 5) — opt-out swarm (6 defaults + 4 default-on-conditional = up to 10 angles), run as a dynamic workflow with **independent per-angle verification** (the self-grading fix); prose Task-tool fallback for sessions without the Workflow tool
- Adaptive Fast Check — 7-category assumption catalog, picks 3 most-likely-to-kill per idea profile
- Separate file per research phase
- `discovery.md` as persistent index, with Live Bets section from pre-mortem
- Five-output handoff: slide deck (stakeholder) + spec.md (engineering) + validation playbook (PM) + design-brief.md (designer) + claude-design-prompts.md (Claude Design integration)
- Optional Wave 3 scenario planning with real experiment artefacts (Phase 6.7)
- Design canvas handoff (Phase 9)
- Confidence scoring and kill signal detection
- Falsifiable kill criteria with calendar dates (Phase 6.5)
- Cross-model review via an independent OpenAI model (GPT-6.3 Astra by default) at two checkpoints
- Lenny's Podcast MCP integration for current PM expert context across all phases
- Session resume
- Shareable — no hardcoded paths, no Obsidian dependency
- Portfolio dashboard (/proveit:dashboard)
- Calibration retro (/proveit:retro)
- Research steering

**Out:**
- Multi-user collaboration
- Web UI (the standalone proveit-web app is a separate codebase, not the plugin)
- Database persistence
- Custom frameworks beyond the embedded set (the question set + named expert frameworks are hardcoded)
- Direct integration write-back to Notion/Linear/Jira (the spec.md is structured to drop in manually)
- Design generation (handoff to Claude Design)
