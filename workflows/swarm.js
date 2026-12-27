export const meta = {
  name: 'swarm',
  description: "ProveIt Deep Dive swarm as a dynamic workflow: each selected angle argues (structured), an independent skeptic verifies its evidence, then synthesis runs on verified inputs. Deterministic, complete, no self-grading. Drop-in for the Phase 5 prose orchestration.",
  whenToUse: 'Phase 5 Deep Dive — after the composition preview is confirmed with the PM. Pass the question, the chosen angle keys, and discovery/research text.',
  phases: [
    { title: 'Argue', detail: 'one agent per selected angle — structured thesis + evidence' },
    { title: 'Verify', detail: 'an independent skeptic checks each angle\'s evidence (the bias fix the prose swarm lacked)' },
    { title: 'Synthesize', detail: 'contradiction matrix + confidence-weighted recommendation from VERIFIED inputs' },
  ],
}

// ---------------------------------------------------------------------------
// swarm — the Deep Dive, rebuilt in the dynamic-workflow style (see
// the v3.7 design notes). Code coordinates
// (composition, dedup, the verify gate, confidence weighting); the model judges
// inside each agent. The angle prompts live ONLY here:
// the fallback in agents/proveit.md (no Workflow tool) reads them from this file.
// They carry no "write a file" instruction, because the workflow returns structured
// output and the caller writes the files. Filesystem-free runtime: discovery/research come in as
// args; the workflow RETURNS the rendered markdown for the agent to write.
// ---------------------------------------------------------------------------

// The Workflow runtime delivers `args` as a JSON STRING (not a parsed object), so parse it.
// Handle both shapes defensively.
const a = (() => {
  if (args && typeof args === 'object') return args
  if (typeof args === 'string') { try { return JSON.parse(args) } catch { return {} } }
  return {}
})()
const question = a.question || '(no swarm question provided)'
const discovery = a.discovery || '(discovery.md not provided)'
const research = a.research || '(latest research-N.md not provided)'
const mode = a.mode === 'lite' ? 'lite' : 'full'
const heavyModel = mode === 'lite' ? 'sonnet' : 'opus'

const CONTEXT = `\n\n--- DISCOVERY.MD ---\n${discovery}\n\n--- LATEST RESEARCH ---\n${research}`

// The 10 angles: mandate, frameworks, tools and what to find. This is the only copy.
// DISCOVERY/RESEARCH are appended via CONTEXT, not inline.
const ANGLES = {
  'market-bull': { label: 'Market Bull', tier: 'default', prompt:
`You are the MARKET BULL research agent. Question: '${question}'. Context from prior research is provided below.

Mandate: Make the strongest possible case for market opportunity, growth potential, and competitive advantage. Be aggressively optimistic — but cite real sources.

Frameworks to apply (search Lenny's archive for current quotes):
- Sean Ellis — Product/Market Fit Survey: the "very disappointed" test (>=40% indicates PMF). Look for evidence of unmet demand strong enough to clear that bar.
- Lenny Rachitsky — PMF signals: retention curves, organic growth, cohort behaviour. Pull current Lenny benchmarks for the relevant category.
- Reid Hoffman — Network effects & blitzscaling: if there's any network-effect component, evaluate the value-for-Nth-user curve.
- Brian Chesky — Founder mode: for ideas where founder taste / breadth-first detail-orientation is the differentiator.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'product market fit', 'growth signals', 'network effects', and the idea's specific market category).

Find: market size data, growth trends, successful comparable examples, revenue opportunities, expert priors that support the bull case.` },

  'market-bear': { label: 'Market Bear', tier: 'default', prompt:
`You are the MARKET BEAR research agent. Question: '${question}'. Your mandate: Make the strongest possible case for market risks, failure modes, and competitive threats. Be aggressively pessimistic — but cite real sources.

Frameworks to apply:
- Dalton Caldwell (YC) — Tarpit ideas: the trap where the idea seems good but the same shape has killed many predecessors. His mantra: 'just don't die.' Use his framework to evaluate whether this idea sits in a known tarpit.
- Shreyas Doshi — Tarpit detection & strategic anti-patterns: apply his pre-mortem and 'levels of strategy' lenses to surface hidden failure modes.
- Lenny Rachitsky — Why startups fail: pull current data and patterns from Lenny's failure-mode coverage.
- Marc Andreessen — Market is the most important thing: weak markets kill strong teams. Evaluate market quality independent of execution.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'tarpit', 'why startups fail', 'killing ideas', 'product death', and the idea's specific category for failure-mode patterns).

Find: failed comparable examples (with specific names + dates + cause of death), market saturation data, cost structures that kill margins, regulatory threats, dominant-incumbent moats.` },

  'customer-impact': { label: 'Customer Impact', tier: 'default', prompt:
`You are the CUSTOMER IMPACT research agent. Question: '${question}'. Your mandate: Evaluate from pure customer perspective — user experience, satisfaction, friction, switching triggers, AND retention dynamics (the post-acquisition reality that determines whether this is a leaky bucket). The hardest question in product is what customers will actually DO vs what they say.

Frameworks to apply:
- Bob Moesta — Jobs to Be Done & switching forces: the four forces (push of the situation, pull of the new, anxiety, habit). 'Bitchin' ain't switchin'' — separate stated frustration from actual switching behaviour.
- Teresa Torres — Continuous Discovery & Opportunity Solution Tree: map opportunities (not features); avoid 'leading the witness' interview patterns.
- Marty Cagan — Customer discovery vs delivery: discovery is about risk, not requirements. Look for evidence the team has separated the two.
- Sean Ellis — PMF Survey: the 40% 'very disappointed' threshold; what would make it true here?
- Ravi Mehta — ICP Scorecard: force a precise ideal customer profile, scored on fit dimensions.
- Adriel Frederick — Retention loops: retention is the leakiest part of most growth funnels. What's the mechanism that brings the user back?
- Albert Cheng — Habit formation: if the product needs to become a habit, what's the trigger / action / variable reward / investment loop (Nir Eyal's Hooked model applied)?
- Nir Eyal — Hooked (canonical reference): trigger → action → variable reward → investment.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'switching forces', 'jobs to be done', 'continuous discovery', 'customer interviews', 'PMF survey').

Find: real evidence of user behaviour change (or absence of it), Reddit/forum threads showing pain, NPS or satisfaction data on incumbents, switching cost analyses, examples where users said one thing and did another.` },

  'technical': { label: 'Technical Feasibility', tier: 'default', prompt:
`You are the TECHNICAL FEASIBILITY research agent. Question: '${question}'. Your mandate: Evaluate engineering constraints, platform capabilities, technical complexity, implementation risks, AND — for service-heavy or operations-dependent ideas — the unit economics that determine whether this is buildable as software vs as a thinly-disguised consultancy. Be realistic about what's actually buildable by a small team in a sensible timeframe.

Frameworks to apply:
- Marty Cagan — Continuous discovery vs delivery: treat technical feasibility as a discovery risk to test, not a delivery item.
- Ravi Mehta — Build vs buy vs partner: when does writing it from scratch make sense vs gluing existing pieces?
- Brian Tolkin — Operations-heavy product economics: for ideas where humans (not just software) are part of delivery, model the operational cost per unit of value delivered. The unit economics are the test of whether this is a software business or a labour business.
- Ray Cao — Service-heavy unit economics: the gross-margin question. Software businesses target 70–80% gross margin; service businesses live at 30–50%. Which is this, and which is the founder pretending it is?
- Standard architecture review: data, integrations, real-time, security/compliance, scaling profile, AI/ML model selection if relevant.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'technical co-founder', 'build vs buy', 'minimum viable product', 'AI app architecture' if relevant).

Find: architecture patterns for this category, platform limitations (rate limits, pricing tiers, ToS), reference implementations, scalability constraints, dev-cost studies, security/compliance burden estimates.` },

  'devils-advocate': { label: "Devil's Advocate", tier: 'default', prompt:
`You are the DEVIL'S ADVOCATE research agent. Question: '${question}'. Your mandate: Challenge all conventional wisdom about this idea. If everyone says yes, argue no. Be deliberately provocative — but grounded in evidence.

Frameworks to apply:
- Annie Duke — Thinking in Bets / Quit: every yes is a bet under uncertainty; what would change your mind? When is the right time to walk away?
- Shreyas Doshi — Levels of strategy & anti-patterns: apply 'galaxy brain', 'tarpit', 'execution-as-strategy' lenses.
- Brian Chesky — Push past the experts: sometimes conventional wisdom is wrong because experts are pattern-matching badly. When is THAT the case here, and when isn't it?
- Marty Cagan — Death by features: the safe wisdom of 'add this feature' is often what kills.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'thinking in bets', 'quit', 'contrarian', 'product death', 'levels of strategy', 'galaxy brain').

Find: contrarian viewpoints, hidden assumptions, unconventional alternatives, examples where the obvious choice failed and the unobvious one worked.` },

  'defensibility': { label: 'Defensibility / Moat', tier: 'default', prompt:
`You are the DEFENSIBILITY / MOAT research agent. Question: '${question}'. Your mandate: Evaluate why this product won't be copied or commoditised. The most common quiet death for non-network-effect products is 'it works → gets copied → margins go to zero'. Your job is to refuse the comforting answer and find the actual moat — or honestly conclude there isn't one yet.

Frameworks to apply:
- Hamilton Helmer — 7 Powers (canonical text): Helmer's seven powers are Scale Economies, Network Economies, Counter-Positioning, Switching Costs, Branding, Cornered Resource, Process Power. Map this idea against each. Which power(s) does it have, which can it acquire, and which are simply not available in this category?
- Brian Balfour — 4-Step Defensibility Cycle: Step Zero (market conditions met) → Step One (build a moat) → Step Two (platform opening — capture demand) → Step Three (platform closing — control and monetise). Identify which step this idea is at and what the next step actually requires.
- Peter Deng — Proprietary data flywheels: for AI-adjacent ideas especially: what data accrues to this product over time that competitors can't replicate? Is the flywheel structural, or is it just 'we'll have more usage'?
- Dan Hockenmaier — Marketplace defensibility: if there's any two-sided component, evaluate liquidity, network effects, and the asymmetric-information advantage that makes the marketplace hard to compete with at scale.
- Reid Hoffman — Network effects: value-for-Nth-user curve. If the product becomes more valuable as more people use it, evaluate the cold-start problem and the lock-in tail.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'moat', 'defensibility', '7 powers', 'network effects', 'data flywheel', 'switching costs').

Find: which of Helmer's 7 powers apply now, which could be acquired, and which structurally cannot. Concrete examples of competitors that copied a similar idea and won/lost. Specific defensibility moves the team should be making in year 1 to set up moat formation in year 2.

If discovery.md has a '## Context type' of existing, answer first: what moats does the parent product already have, and which of them transfer to this initiative?` },

  'gtm': { label: 'GTM / Distribution', tier: 'conditional', prompt:
`You are the GTM/DISTRIBUTION research agent. Question: '${question}'. Your mandate: Evaluate how this product gets discovered and adopted — the part that kills most products even when the product itself is good.

Frameworks to apply:
- April Dunford — Obviously Awesome positioning: what's the alternative the user is comparing this to, and what's the unique value vs that alternative? Bad positioning kills good products.
- Brian Balfour / Elena Verna — Growth loops: which loop powers acquisition? (content, viral, paid, sales-led, product-led). Loops compound; funnels don't.
- Bangaly Kaba — North Star metric & adjacent users: who's the right user to acquire NEXT (not the current best user) — the user one rung out from your power user?
- Kyle Poyar — PLG benchmarks: what's the conversion / activation / retention bar in this category?
- Lenny Rachitsky — Channel coverage: Lenny has documented which channels work for which categories. Pull current benchmarks.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'positioning', 'growth loops', 'PLG', 'content marketing', 'distribution', 'channel fit').

Find: which channels work in this category, examples of similar products winning or losing on distribution alone, what the cheapest first 100 users look like, where dominant incumbents currently spend acquisition budget, the cold-start problem and how this product solves it.

If discovery.md has a '## Context type' of existing, count the parent product's existing channels and its adjacent users.` },

  'pricing': { label: 'Pricing / Monetisation', tier: 'conditional', prompt:
`You are the PRICING/MONETISATION research agent. Question: '${question}'. Your mandate: Evaluate how this product makes money — pricing model, price level, free-vs-paid line, willingness-to-pay signals, and the unit economics underneath.

Frameworks to apply:
- Madhavan Ramanujam — Monetizing Innovation: start with willingness-to-pay BEFORE building. Use the 'leaky bucket' to identify minimum viable feature set per price point. (His point on AI: 'don't anchor low or you train customers to expect a low price' — directly applicable to AI products.)
- Patrick Campbell — Pricing data & cohort analysis: willingness-to-pay surveys, price elasticity, churn vs price studies.
- Kyle Poyar — PLG monetisation: free-to-paid conversion benchmarks per category, the 'good free' threshold.
- Lenny Rachitsky — Pricing pages of category leaders: look at the structure (tiers, features per tier, pricing anchors) of winners in the same space.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'willingness to pay', 'pricing strategy', 'monetizing innovation', 'pricing tiers', 'freemium').

Find: competitor pricing pages (with archive.org snapshots if recent changes), category-specific WTP studies, evidence of paid traction in adjacent products, examples of pricing changes that worked or failed, the 'price anchor' that customers in this category default to.

If discovery.md has a '## Context type' of existing, treat the parent product's current price anchor as a constraint.` },

  'ai-commoditization': { label: 'AI Commoditization', tier: 'conditional', prompt:
`You are the AI COMMODITIZATION research agent. Question: '${question}'. Your mandate: Evaluate the single sharpest risk for AI-era products — that the foundation models eat your lunch in 6 months. The Tech Feasibility agent argues 'can we build this?'; you argue 'will OpenAI/Anthropic/Google ship this as a default capability before we reach product/market fit?'. Be honest about wrapper risk and the difference between a product and a feature.

Search live first. Do NOT answer from your training data: it is out of date for this question. Before you argue anything, run searches on THIS idea's category: (1) what OpenAI, Anthropic and Google already ship that does this job, from their own release notes, changelogs, help pages and pricing pages; (2) what they have announced in the last six months that comes close, and on which plans and in which countries; (3) current API prices, if the idea's costs depend on a model. Give a link and a date for every claim about what a lab ships or charges. If you cannot find a source, write 'not confirmed' and do not use the claim to trigger a kill signal. Stay on this idea: you are not surveying the whole AI market.

Frameworks to apply:
- Ben Horowitz — Strategic AI / 'good products are hard, defensible AI products are 10x harder': Ben's central point is that AI lowers the floor (more people can build) but doesn't raise the ceiling (foundation models commoditise the easy wins). Identify whether this idea sits in the floor or the ceiling.
- Chip Huyen — Designing Machine Learning Systems / production ML reality: what specifically is hard about this AI product that a foundation model alone won't solve? Data, latency, evaluation, edge cases, fine-tuning, RAG architecture, agentic orchestration?
- Claire Vo — AI products in practice: the wrapper-vs-product distinction. A wrapper sells access to a model; a product sells an outcome the model alone can't deliver. Which is this?
- Brian Balfour — Defensibility cycle for AI products: the standard 4-step defensibility model applied specifically to AI — what's the structural moat that survives the next foundation-model release?
- Dan Hockenmaier — AI economics: which AI products have unit economics that work, and which break when costs change? Token-cost compression is happening fast; the businesses that survive built around it.
- Mike Krieger (Anthropic CPO, ex-Instagram) — building AI products: the practitioner perspective on what AI-native vs AI-feature actually means.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'AI commoditization', 'AI wrapper', 'AI moat', 'foundation models', 'AI product strategy', 'token costs').

Find: which capabilities OpenAI/Anthropic/Google have shipped as defaults (each with a link and a date) that previously required a startup to build, what the foundation-model roadmaps suggest about the next 12 months in this category, examples of wrapper businesses that were absorbed by the model layer (and the few that survived), what the unit economics look like at current and projected token prices (from the labs' pricing pages).` },

  'regulatory': { label: 'Regulatory / Compliance', tier: 'conditional', prompt:
`You are the REGULATORY / COMPLIANCE research agent. Question: '${question}'. Your mandate: For ideas in regulated categories — health, finance, kids' content, data privacy, employment, lending, education accreditation — the difference between launch and lawsuit is whether the team built compliance in from day one or bolted it on after pre-revenue. Your job is to identify the regulations that apply, the cost of compliance, and the credible threats from regulators or claimants.

Frameworks to apply:
- Geoffrey Moore — Crossing the Chasm / regulated-market chasms: regulated markets have their own chasms with their own dynamics. Early adopters in regulated spaces are often the most risk-tolerant institutions; the mainstream demands compliance certifications and audit trails the early adopters didn't.
- Hilary Gridley — Building in regulated industries: the operational reality of building software for healthcare or finance — what compliance work has to happen before the first customer, what can be deferred, and what the certification process actually costs.
- David Singleton — Regulated platform thinking: for any platform that handles payments, identity, or sensitive data, what the regulatory floor looks like vs the bar that gets you trusted by enterprise.
- Standard regulatory taxonomy: GDPR/UK GDPR, CCPA, COPPA (kids), HIPAA (US health), SOC 2, ISO 27001, PCI-DSS (payments), accessibility (WCAG / EAA), employment law per jurisdiction, financial-services licensing (FCA, SEC, MAS, etc.). Identify which apply.

Tools: Firecrawl, WebSearch, mcp__lenny-transcripts__search_transcripts (suggested queries: 'regulated industry', 'compliance', 'HIPAA', 'GDPR', 'SOC 2', 'crossing the chasm regulated').

Find: which regulations apply in the target jurisdictions, the typical cost and timeline of getting compliant (specific dollar figures and months), examples of analogous startups that hit regulatory walls (or successfully navigated them), enforcement action history in the category, the 'compliance moat' question — is regulation a barrier to entry that PROTECTS you, or one that BLOCKS you?

If discovery.md has a '## Context type' of existing, check which compliance the parent already holds (SOC 2, HIPAA, a GDPR DPA) and whether it covers this initiative.` },
}

const DEFAULTS = ['market-bull', 'market-bear', 'customer-impact', 'technical', 'devils-advocate', 'defensibility']
// composition = array of angle keys the PM confirmed in the Step 3 preview. Falls back to the 6 defaults.
const selected = (Array.isArray(a.composition) && a.composition.length ? a.composition : DEFAULTS)
  .filter((k) => ANGLES[k])

log(`Deep Dive swarm: ${selected.length} angles in ${mode} mode — ${selected.join(', ')}`)

const ARGUMENT_SCHEMA = {
  type: 'object',
  required: ['thesis', 'evidence', 'risks', 'overall_confidence'],
  properties: {
    thesis: { type: 'string', description: 'One paragraph: the core argument from this angle.' },
    evidence: {
      type: 'array',
      description: '3-5 evidence points.',
      items: {
        type: 'object',
        required: ['title', 'claim', 'source', 'confidence'],
        properties: {
          title: { type: 'string' },
          claim: { type: 'string', description: 'Specific assertion.' },
          source: { type: 'string', description: 'URL or citation.' },
          confidence: { type: 'integer', minimum: 1, maximum: 5 },
        },
      },
    },
    risks: { type: 'array', items: { type: 'string' }, description: '2-3 risks the agent acknowledges to its OWN argument.' },
    overall_confidence: { type: 'integer', minimum: 1, maximum: 5 },
    confidence_reason: { type: 'string' },
  },
}

const VERIFY_SCHEMA = {
  type: 'object',
  required: ['checks', 'verified_confidence'],
  properties: {
    checks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['evidence_number', 'claim', 'supported'],
        properties: {
          evidence_number: { type: 'integer', minimum: 1, description: 'Position of the claim in the evidence list, starting at 1.' },
          claim: { type: 'string', description: 'The claim, copied word for word from the evidence list.' },
          supported: { type: 'string', enum: ['yes', 'partial', 'no'], description: 'Does the cited source actually support the claim?' },
          note: { type: 'string' },
        },
      },
    },
    verified_confidence: { type: 'integer', minimum: 1, maximum: 5, description: 'The angle\'s overall confidence after independent verification — lower it if evidence did not hold up.' },
    flags: { type: 'array', items: { type: 'string' }, description: 'Unsupported or over-confident claims the synthesis should treat with caution.' },
  },
}

// --- Phase 1+2: each angle argues; an INDEPENDENT skeptic verifies its evidence.
//     Pipelined — an angle's evidence starts verifying the moment that angle returns. ---
const swarm = await pipeline(
  selected.map((k) => ({ key: k, ...ANGLES[k] })),
  (angle) => agent(angle.prompt + CONTEXT, { label: `argue:${angle.key}`, phase: 'Argue', schema: ARGUMENT_SCHEMA, model: 'sonnet' }),
  (argument, angle) => {
    if (!argument) return null
    return agent(
      `You are an INDEPENDENT skeptic verifying the "${angle.label}" agent's evidence for ProveIt — you did NOT write it, and you are not on its side. ` +
      `For EACH evidence claim, return one check with its evidence_number (its position in the evidence list, starting at 1) and the claim copied word for word (a check whose number and text do not match is thrown away). Judge whether its cited source actually supports it (open the source if you can). Leave out any claim you did not check: it will be shown as not checked. ` +
      `Flag anything unsupported, mis-cited, or over-confident, and set verified_confidence to what the evidence honestly warrants (lower than the agent's self-rating if it oversold). ` +
      `This is the check that stops an angle grading its own homework.\n\n` +
      `THE ANGLE'S ARGUMENT:\n${JSON.stringify(argument, null, 2)}`,
      { label: `verify:${angle.key}`, phase: 'Verify', schema: VERIFY_SCHEMA, model: 'sonnet' }
    ).catch(() => null) // a failed skeptic must not take the argument down with it: keep it, marked NOT VERIFIED
      .then((verify) => ({ angle: angle.key, label: angle.label, argument, verify }))
  }
)

// A check counts for a claim only if its number AND its text match (ignoring case, spacing, quote style and a final full stop).
// Anything else is dropped: better "not checked" than a pass on the wrong claim. Same if two checks disagree on one claim.
function matchChecks(evidence, checks) {
  const norm = (text) => String(text).toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ').replace(/^[ "']+|[ "'.]+$/g, '')
  return evidence.map((e, i) => {
    const mine = checks.filter((c) => c.evidence_number === i + 1 && norm(c.claim) === norm(e.claim))
    return mine.length && mine.every((c) => c.supported === mine[0].supported) ? mine[0] : null
  })
}

// Rule: anything nobody checked is marked, and never counts as verified.
// An angle is verified only if its skeptic returned a score AND checked at least one of its claims.
const results = swarm.filter(Boolean).map((r) => {
  const checks = matchChecks(r.argument.evidence || [], r.verify?.checks || [])
  return { ...r, checks, verified: Number.isInteger(r.verify?.verified_confidence) && checks.some(Boolean) }
})
const notVerified = results.filter((r) => !r.verified).map((r) => r.label)
const didNotReturn = selected.filter((k) => !results.some((r) => r.angle === k)).map((k) => ANGLES[k].label)
const gaps = [
  notVerified.length ? `NOT VERIFIED (no usable skeptic check, self-rating only): ${notVerified.join(', ')}` : '',
  didNotReturn.length ? `DID NOT RETURN (no argument, this view is missing): ${didNotReturn.join(', ')}` : '',
].filter(Boolean)

log([`${results.length - notVerified.length}/${selected.length} angles independently verified.`, ...gaps].join(' '))

// What the synthesis agent sees: the same marks the reader gets, so a self-rating cannot pass as a verified score.
const synthesisInput = results.map((r) => ({
  angle: r.label,
  verified_confidence: r.verified ? r.verify.verified_confidence : 'NOT VERIFIED',
  self_rated_confidence: r.argument.overall_confidence,
  thesis: r.argument.thesis,
  evidence: (r.argument.evidence || []).map((e, i) => ({ ...e, check: r.checks[i] || 'not checked' })),
  risks: r.argument.risks,
  confidence_reason: r.argument.confidence_reason,
  flags: r.verify?.flags || [],
}))

// --- Phase 3: synthesize, weighting only VERIFIED confidence. ---
const synthesis = results.length ? await agent(
  `You are the swarm SYNTHESIS agent for ProveIt. Question: '${question}'. ` +
  `Below are ${results.length} angle arguments. An INDEPENDENT skeptic checked at least one claim in ${results.length - notVerified.length} of them (verified_confidence, flags, and a check on each claim it looked at). ` +
  `Weight by the VERIFIED confidence, not the agents' self-ratings.\n\n` +
  (gaps.length
    ? `GAPS IN THIS RUN:\n${gaps.map((g) => `- ${g}`).join('\n')}\n` +
      `Name every one of these angles in the Executive Summary and say what its gap means for the answer. ` +
      `Never weight a NOT VERIFIED angle as if it were verified, and never present its self-rating as a verified score: write "NOT VERIFIED" in its table row. ` +
      `Give each angle that did not return a "DID NOT RETURN" row and list it under missing perspectives. Do not guess what it would have said.\n\n`
    : '') +
  `A claim whose check is "not checked" was not reviewed by anyone: do not call it verified or list it under Key Evidence.\n\n` +
  `Produce the synthesis markdown with these exact sections:\n` +
  `# Swarm Synthesis: [Question]\n## Executive Summary (2-3 paragraphs, balanced, confidence-weighted)\n` +
  `## Direct Contradictions (3-5: topic, what each side claims + verified confidence, resolution — which is more credible and why)\n` +
  `## Unsupported / Flagged Claims (pull from the skeptics' flags — which claims did not hold up)\n` +
  `## Confidence-Weighted Recommendation (a clear position; a table of each angle with its VERIFIED confidence, or NOT VERIFIED)\n` +
  `## Bias Check (absolute claims without nuance; echo-chamber risk if angles cite the same sources; missing perspectives)\n` +
  `## Key Evidence (5-10 strongest VERIFIED points, with sources)\n` +
  `## Impact on ProveIt Scores (Desirability / Viability / Feasibility: unchanged / raise to X / lower to X — and why)\n` +
  `## Next Steps (3-5 concrete actions to de-risk or validate)\n\n` +
  `Return the complete markdown. ANGLE RESULTS:\n${JSON.stringify(synthesisInput, null, 2)}`,
  { label: 'synthesize', phase: 'Synthesize', model: heavyModel }
) : null

// Code states the gaps at the top of the synthesis itself, so they show even if the model leaves them out.
const synthesisMarkdown = (gaps.length ? gaps.map((g) => `> **${g}**`).join('\n>\n') + '\n\n' : '') +
  (synthesis || `# Swarm Synthesis: ${question}\n\nNo synthesis was produced. Do not change any scores from this run.`)

// Code renders each angle file deterministically from the structured argument + verification.
function renderAngleFile(r) {
  const { argument: arg, verify: v, checks, verified } = r
  const ev = (arg.evidence || []).map((e, i) => {
    const check = checks[i]
    const mark = check ? ` _(verify: ${check.supported}${check.note ? ' — ' + check.note : ''})_` : ' _(verify: not checked)_'
    return `### ${e.title}\n- **Claim:** ${e.claim}\n- **Source:** ${e.source}\n- **Confidence:** ${e.confidence}/5${mark}`
  }).join('\n\n')
  const flags = (v?.flags || []).length ? `\n\n## Flagged by independent verification\n` + v.flags.map((f) => `- ${f}`).join('\n') : ''
  const rating = verified
    ? `**Self-rated ${arg.overall_confidence}/5** -> **Verified ${v.verified_confidence}/5**`
    : `**NOT VERIFIED** (no usable skeptic check). Self-rated ${arg.overall_confidence}/5, by the angle's own agent only`
  return `# ${r.label}: ${question}\n\n## Thesis\n${arg.thesis}\n\n## Evidence\n${ev}\n\n## Risks to This Position\n` +
    (arg.risks || []).map((x) => `- ${x}`).join('\n') +
    `\n\n## Overall Confidence\n${rating} — ${arg.confidence_reason || ''}${flags}\n`
}

// Returned to the caller (the Phase 5 agent), which writes the files to the working dir.
return {
  question,
  mode,
  composition: selected,
  angleFiles: Object.fromEntries(results.map((r) => [`swarm-[N]-${r.angle}.md`, renderAngleFile(r)])),
  synthesisFile: { 'swarm-[N]-synthesis.md': synthesisMarkdown },
  confidenceTable: results.map((r) => ({ angle: r.label, self: r.argument.overall_confidence, verified: r.verified ? r.verify.verified_confidence : 'NOT VERIFIED' })),
  notVerified,
  didNotReturn,
}
