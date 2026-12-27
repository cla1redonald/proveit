// Local test for workflows/swarm.js. Free: every agent call is stubbed, so no model runs.
//   node --test scripts/swarm.workflow.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../workflows/swarm.js', import.meta.url), 'utf8')
  .replace('export const meta', 'const meta')
const AsyncFunction = (async () => {}).constructor

const argument = (key) => ({
  thesis: `${key} thesis`,
  evidence: [1, 2].map((n) => ({ title: `Point ${n}`, claim: `${key} claim ${n}`, source: `https://example.com/${n}`, confidence: 5 })),
  risks: ['a risk'],
  overall_confidence: 5,
  confidence_reason: 'sounds right',
})
const fullCheck = (key) => ({
  checks: [1, 2].map((n) => ({ evidence_number: n, claim: `${key} claim ${n}`, supported: 'yes' })),
  verified_confidence: 3,
  flags: [],
})

// Mirrors the runtime: stages get (previous, item, index), and a stage that throws makes the item null.
const pipeline = (items, ...stages) => Promise.all(items.map(async (item, i) => {
  let value = item
  try { for (const stage of stages) value = await stage(value, item, i) } catch { return null }
  return value
}))

// `replies` overrides the reply for a label. A function is called, so it can throw.
async function run(replies = {}, composition = ['market-bull', 'market-bear']) {
  const logs = []
  const prompts = {}
  const agent = async (prompt, { label }) => {
    prompts[label] = prompt
    if (label in replies) return typeof replies[label] === 'function' ? replies[label]() : replies[label]
    const [kind, key] = label.split(':')
    if (kind === 'argue') return argument(key)
    if (kind === 'verify') return fullCheck(key)
    return '# Swarm Synthesis: Q\nbody'
  }
  const body = new AsyncFunction('args', 'agent', 'pipeline', 'log', 'phase', source)
  const out = await body(JSON.stringify({ question: 'Q', composition }), agent, pipeline, (m) => logs.push(m), () => {})
  return { out, logs: logs.join('\n'), prompts, synthesis: out.synthesisFile['swarm-[N]-synthesis.md'] }
}
const bull = (r) => r.out.angleFiles['swarm-[N]-market-bull.md']
const bear = (r) => r.out.angleFiles['swarm-[N]-market-bear.md']

function assertBullNotVerified(r) {
  assert.match(bull(r), /NOT VERIFIED/)
  assert.match(bull(r), /Self-rated 5\/5/)
  assert.doesNotMatch(bull(r), /Verified \d\/5/)
  assert.equal(bull(r).match(/verify: not checked/g)?.length, 2)
  assert.match(bear(r), /Verified 3\/5/)
  assert.deepEqual(r.out.notVerified, ['Market Bull'])
  assert.deepEqual(r.out.didNotReturn, [])
  assert.equal(r.out.confidenceTable[0].verified, 'NOT VERIFIED')
  assert.match(r.logs, /1\/2 angles independently verified/)
  assert.match(r.logs, /NOT VERIFIED[^\n]*: Market Bull/)
  assert.match(r.prompts.synthesize, /NOT VERIFIED[^\n]*: Market Bull\n/)
  assert.match(r.synthesis, /NOT VERIFIED[^\n]*: Market Bull/)
}

test('all verified: no warnings, verified scores shown', async () => {
  const r = await run()
  assert.match(bull(r), /Verified 3\/5/)
  assert.doesNotMatch(bull(r) + bear(r) + r.synthesis + r.logs, /NOT VERIFIED|not checked|did not return/i)
  assert.deepEqual(r.out.notVerified, [])
  assert.deepEqual(r.out.didNotReturn, [])
  assert.deepEqual(r.out.confidenceTable.map((x) => x.verified), [3, 3])
  assert.equal(r.synthesis, '# Swarm Synthesis: Q\nbody')
})

test('skeptic returns nothing: angle is NOT VERIFIED', async () => {
  assertBullNotVerified(await run({ 'verify:market-bull': null }))
})

test('skeptic throws: the argument is kept and marked NOT VERIFIED', async () => {
  assertBullNotVerified(await run({ 'verify:market-bull': () => { throw new Error('died') } }))
})

test('skeptic gives a score but checks no claim: angle is NOT VERIFIED', async () => {
  const r = await run({ 'verify:market-bull': { checks: [], verified_confidence: 5, flags: ['smells off'] } })
  assertBullNotVerified(r)
  assert.match(bull(r), /smells off/)
})

test('skeptic skips one claim: only that claim is marked, for the reader and the synthesis', async () => {
  const r = await run({ 'verify:market-bull': { checks: [{ evidence_number: 1, claim: 'market-bull claim 1', supported: 'partial' }], verified_confidence: 2 } })
  assert.match(bull(r), /Verified 2\/5/)
  assert.equal(bull(r).match(/verify: partial/g)?.length, 1)
  assert.equal(bull(r).match(/verify: not checked/g)?.length, 1)
  assert.equal(r.prompts.synthesize.match(/"check": "not checked"/g)?.length, 1)
  assert.doesNotMatch(r.prompts.synthesize, /a check on each claim[,)]/)
  assert.match(r.prompts.synthesize, /checked at least one claim in 2 of them/)
  assert.deepEqual(r.out.notVerified, [])
})

// The mark printed under each of Market Bull's claims, in order.
const marks = (r) => [1, 2].map((n) =>
  bull(r).split(`market-bull claim ${n}\n`)[1].split('\n#')[0].match(/_\(verify: ([a-z ]+)/)[1])
const check = (evidence_number, claim, supported) => ({ evidence_number, claim: `market-bull claim ${claim}`, supported })
const withChecks = (...checks) => run({ 'verify:market-bull': { checks, verified_confidence: 4 } })

test('each check lands on its own claim, whatever order they come in', async () => {
  const r = await withChecks(check(2, 2, 'no'), check(1, 1, 'yes'))
  assert.deepEqual(marks(r), ['yes', 'no'])
})

test('number and claim text disagree: the check is not trusted', async () => {
  const r = await withChecks(check(1, 2, 'yes'))
  assert.deepEqual(marks(r), ['not checked', 'not checked'])
  assertBullNotVerified(r)
})

test('reworded claim: the check is not trusted, but case, spacing and outer quotes do not matter', async () => {
  const reworded = { evidence_number: 1, claim: 'something else entirely', supported: 'yes' }
  const sameWords = { evidence_number: 2, claim: '"Market-Bull  claim 2."', supported: 'yes' }
  assert.deepEqual(marks(await withChecks(reworded, sameWords)), ['not checked', 'yes'])
})

test('a sign that changes the meaning is not ignored', async () => {
  const argue = { ...argument('market-bull'), evidence: [{ title: 'P', claim: 'market-bull claim > 5%', source: 's', confidence: 5 }] }
  const marked = async (claim) => bull(await run({
    'argue:market-bull': argue,
    'verify:market-bull': { checks: [{ evidence_number: 1, claim, supported: 'yes' }], verified_confidence: 4 },
  })).match(/_\(verify: ([a-z ]+)/)[1]
  assert.equal(await marked('market-bull claim < 5%'), 'not checked')
  assert.equal(await marked('market-bull claim > 5%'), 'yes')
})

test('one misnumbered check does not spoil the good one, in any order', async () => {
  assert.deepEqual(marks(await withChecks(check(1, 2, 'no'), check(1, 1, 'yes'))), ['yes', 'not checked'])
  assert.deepEqual(marks(await withChecks(check(1, 1, 'yes'), check(1, 2, 'no'))), ['yes', 'not checked'])
})

test('two checks give one claim different answers: neither is trusted', async () => {
  const r = await withChecks(check(1, 1, 'yes'), check(1, 1, 'no'), check(2, 2, 'yes'))
  assert.deepEqual(marks(r), ['not checked', 'yes'])
})

test('angle returns nothing: it is named as missing everywhere', async () => {
  const r = await run({ 'argue:market-bull': null })
  assert.equal(bull(r), undefined)
  assert.equal('verify:market-bull' in r.prompts, false)
  assert.deepEqual(r.out.didNotReturn, ['Market Bull'])
  assert.deepEqual(r.out.notVerified, [])
  assert.match(r.logs, /DID NOT RETURN[^\n]*: Market Bull/)
  assert.match(r.prompts.synthesize, /DID NOT RETURN[^\n]*: Market Bull\n/)
  assert.match(r.synthesis, /DID NOT RETURN[^\n]*: Market Bull/)
})

test('no angle returns: no synthesis is invented', async () => {
  const r = await run({ 'argue:market-bull': null, 'argue:market-bear': null })
  assert.equal('synthesize' in r.prompts, false)
  assert.match(r.synthesis, /DID NOT RETURN[^\n]*: Market Bull, Market Bear/)
  assert.match(r.synthesis, /No synthesis/)
})
