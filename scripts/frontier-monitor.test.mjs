// Tests for the frontier monitor. Free and offline: the Claude API, the GitHub API and the git remote are all stand-ins.
//   node --test scripts/frontier-monitor.test.mjs
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AGENT_ID, BUDGET, DEPLOYMENT_ID, MODEL, REPO, apply, status, test as testRun, unpause } from './frontier-monitor.mjs'

// ---------------------------------------------------------------- the live settings

const patLike = ['github', 'pat', 'example'].join('_')
const instructions = 'Use scripts/frontier_pr.py'

function fakeClaude({ others = [], credentials = 1, ignoreBudget = false, timezone = 'UTC' } = {}) {
  const writes = []
  const agent = { id: AGENT_ID, version: 4, model: { id: 'claude-sonnet-5' }, system: 'old' }
  const live = {
    id: DEPLOYMENT_ID, status: 'active', archived_at: null, agent: { version: 4 }, vault_ids: ['v1'], budget: null,
    schedule: { expression: '0 5 1,15 * *', timezone, upcoming_runs_at: ['2027-01-01T05:00:00Z'] },
  }
  const list = (items) => (async function* pages() { yield* items })()
  const client = { beta: {
    agents: {
      retrieve: async () => ({ ...agent }),
      update: async (_id, body) => {
        writes.push(['agent', body])
        Object.assign(agent, { version: agent.version + 1, model: { id: body.model }, system: body.system })
      },
    },
    deployments: {
      retrieve: async () => ({ ...live }),
      list: () => list([live, ...others]),
      update: async (_id, body) => {
        writes.push(['deployment', body])
        Object.assign(live, { agent: { version: agent.version }, budget: ignoreBudget ? null : body.budget })
      },
      unpause: async (id) => { writes.push(['unpause', id]) },
      run: async () => { writes.push(['run']); return { session_id: 's1' } },
    },
    deploymentRuns: { list: () => list([
      { created_at: '2026-12-15T05:00:00Z', session_id: 's0' },
      { created_at: '2026-12-01T05:00:00Z', session_id: null, error: { type: 'unknown_error' } },
    ]) },
    sessions: {
      retrieve: async () => ({ status: 'idle', usage: { list_cost: { amount: '231', currency: 'USD' } } }),
      events: { list: () => list([
        { type: 'agent.message', content: [{ type: 'text', text: 'PR updated' }] },
        { type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
      ]) },
    },
    vaults: { credentials: {
      list: () => list(Array.from({ length: credentials }, (_, i) => ({ id: `c${i}`, archived_at: null, auth: { secret_name: 'GITHUB_TOKEN' } }))),
      update: async (id, body) => { writes.push(['credential', body]) },
    } },
  } }
  return { client, writes, live }
}

const fakeGitHub = ({ push = true, openPrs = true, text = instructions } = {}) => async (url, init = {}) => (
  init.method === 'POST' ? new Response('{}', { status: openPrs ? 422 : 403 }) : new Response(url.endsWith(REPO) ? JSON.stringify({ permissions: { push } }) : text, {
    headers: { 'github-authentication-token-expiration': '2027-12-26 00:00:00 UTC' },
  }))

function recorder() {
  const lines = []
  return { log: (line) => lines.push(line), text: () => lines.join('\n') }
}

test('apply updates the one agent and schedule in place, with the cap', async () => {
  const { client, writes, live } = fakeClaude()
  const out = recorder()
  await apply(client, { githubToken: patLike, fetchFn: fakeGitHub(), log: out.log })
  assert.deepEqual(writes.map(([kind]) => kind), ['credential', 'agent', 'deployment'])
  assert.equal(writes[1][1].model, MODEL)
  assert.equal(writes[1][1].system, instructions)
  assert.deepEqual(writes[2][1].budget, BUDGET)
  assert.equal(writes[2][1].budget.max_list_cost.amount, '500')
  assert.equal(live.agent.version, 5)
  assert.match(out.text(), /Cap: \$5\.00 per run/)
  assert.match(out.text(), /expires: 2027-12-26/)
  assert.ok(!out.text().includes(patLike), 'the token must never be printed')
})

test('apply changes nothing when a check fails', async () => {
  const cases = [
    ['a broad GitHub login', {}, { githubToken: 'gho_example' }, /not a fine-grained/],
    ['a read-only token', {}, { fetchFn: fakeGitHub({ push: false }) }, /cannot write/],
    ['a token that cannot open PRs', {}, { fetchFn: fakeGitHub({ openPrs: false }) }, /Pull requests: read and write/],
    ['an unmerged PR', {}, { fetchFn: fakeGitHub({ text: 'the old instructions' }) }, /Merge the PR first/],
    ['a second active schedule', { others: [{ id: 'depl_other', status: 'active' }] }, {}, /depl_other/],
    ['two stored tokens', { credentials: 2 }, {}, /found 2/],
  ]
  for (const [name, live, options, message] of cases) {
    const { client, writes } = fakeClaude(live)
    await assert.rejects(apply(client, { githubToken: patLike, fetchFn: fakeGitHub(), log() {}, ...options }), message, name)
    assert.deepEqual(writes, [], name)
  }
})

test('apply fails loudly if the cap or timezone did not stick', async () => {
  const { client } = fakeClaude({ ignoreBudget: true })
  await assert.rejects(apply(client, { githubToken: patLike, fetchFn: fakeGitHub(), log() {} }), /the cap is not set/)
  const wrongZone = fakeClaude({ timezone: 'America/New_York' })
  await assert.rejects(apply(wrongZone.client, { githubToken: patLike, fetchFn: fakeGitHub(), log() {} }), /the schedule is wrong/)
})

test('a test run will not start without the cap, and reports its cost', async () => {
  const { client, writes, live } = fakeClaude()
  await assert.rejects(testRun(client, { log() {} }), /no run was started/)
  assert.deepEqual(writes, [])
  live.budget = BUDGET
  const out = recorder()
  await testRun(client, { log: out.log, wait: 1 })
  assert.deepEqual(writes, [['run']])
  assert.match(out.text(), /Finished: idle \(end_turn\)\. Cost: \$2\.31\nPR updated/)
})

test('unpause refuses a schedule with no cap, or a second active one', async () => {
  const uncapped = fakeClaude()
  await assert.rejects(unpause(uncapped.client), /does not have the expected cap/)
  const doubled = fakeClaude({ others: [{ id: 'depl_other', status: 'active' }] })
  doubled.live.budget = BUDGET
  await assert.rejects(unpause(doubled.client), /depl_other/)
  assert.deepEqual([...uncapped.writes, ...doubled.writes], [])
  const good = fakeClaude()
  good.live.budget = BUDGET
  await unpause(good.client)
  assert.deepEqual(good.writes, [['unpause', DEPLOYMENT_ID]])
})

test('status shows a missing cap, a second schedule and what runs cost', async () => {
  const { client, writes } = fakeClaude({ others: [{ id: 'depl_other', status: 'active' }] })
  const out = recorder()
  await status(client, out.log)
  assert.match(out.text(), /Cap: +NONE/)
  assert.match(out.text(), /WARNING: .*depl_other/)
  assert.match(out.text(), /2026-12-15 {2}\$2\.31/)
  assert.match(out.text(), /2026-12-01 {2}failed to start: unknown_error/)
  assert.deepEqual(writes, [])
})

// ---------------------------------------------------------------- one pull request

const helper = fileURLToPath(new URL('./frontier_pr.py', import.meta.url))
const today = new Date().toISOString().slice(0, 10)
let root, remote, work, bin, store

const snapshot = ({ price = '$4 / $20', state = 'Pressured' } = {}) => [
  '# Frontier Snapshot', '', 'snapshot_version: 6', 'generated: 2026-12-26', '',
  '## 1. Flagships', '', `Opus costs ${price}`, '', '## 2. Capabilities', '', '## 3. Watchlist', '',
  '| Category | Status | Signal |', '|---|---|---|', `| Decks | **${state}** | A signal |`, '',
  '## 4. Prices', '', '## 5. Tooling', '', '## 6. Change log', '',
].join('\n')

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
const prs = () => JSON.parse(readFileSync(store, 'utf8'))
const setPrs = (list) => writeFileSync(store, JSON.stringify(list))
const edit = (options) => writeFileSync(join(work, 'docs/frontier-snapshot.md'), snapshot(options))
const run = (...args) => spawnSync('python3', [helper, ...args], {
  cwd: work, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PR_STORE: store, TMPDIR: root },
})
const save = (title, body = 'What changed') => {
  writeFileSync(join(root, 'body.md'), body)
  return run('save', '--title', title, '--body-file', join(root, 'body.md'))
}
const ok = (result) => { assert.equal(result.status, 0, result.stderr); return result.stdout }
const stopped = (result, message) => { assert.equal(result.status, 1, result.stdout); assert.match(result.stderr, message) }
const freshClone = () => { rmSync(work, { recursive: true, force: true }); git(root, 'clone', '-q', remote, work) }

// Stands in for curl, and keeps pull requests in a JSON file.
const fakeCurl = `#!/usr/bin/env node
const fs = require('fs')
const args = process.argv.slice(2)
const method = args[args.indexOf('-X') + 1]
const url = new URL(args.at(-1))
const list = JSON.parse(fs.readFileSync(process.env.PR_STORE, 'utf8'))
const reply = (code, body) => { process.stdout.write(JSON.stringify(body) + '\\n' + code); process.exit(0) }
if (list === 'down') reply(503, { message: 'unavailable' })
const body = method === 'GET' ? null : JSON.parse(fs.readFileSync(0, 'utf8'))
const keep = () => fs.writeFileSync(process.env.PR_STORE, JSON.stringify(list))
const number = Number(url.pathname.match(/\\/(\\d+)/)?.[1])
if (method === 'GET') reply(200, url.searchParams.get('page') === '1' ? list.filter((p) => p.state === 'open') : [])
if (method === 'PATCH') { const pr = list.find((p) => p.number === number); Object.assign(pr, body); keep(); reply(200, pr) }
if (url.pathname.endsWith('/labels')) { list.find((p) => p.number === number).labels = body.labels; keep(); reply(200, []) }
const pr = { ...body, number: 200 + list.length, state: 'open', html_url: 'https://example.com/pr', head: { ref: body.head, repo: { full_name: '${REPO}' } } }
list.push(pr); keep(); reply(201, pr)
`

before(() => { root = mkdtempSync(join(tmpdir(), 'frontier-pr-')) })
after(() => rmSync(root, { recursive: true, force: true }))
beforeEach(() => {
  for (const name of ['remote.git', 'work', 'bin']) rmSync(join(root, name), { recursive: true, force: true })
  ;[remote, work, bin, store] = ['remote.git', 'work', 'bin', 'prs.json'].map((name) => join(root, name))
  setPrs([])
  mkdirSync(bin)
  writeFileSync(join(bin, 'curl'), fakeCurl)
  chmodSync(join(bin, 'curl'), 0o755)
  git(root, 'init', '-q', '--bare', '-b', 'main', remote)
  git(root, 'clone', '-q', remote, work)
  git(work, 'checkout', '-q', '-B', 'main')
  mkdirSync(join(work, 'docs'))
  edit()
  copyFileSync(helper, join(work, 'helper-copy.py'))
  git(work, 'add', '-A')
  git(work, 'commit', '-qm', 'first')
  git(work, 'push', '-q', 'origin', 'main')
})

test('two runs in a row end with one PR, not two', () => {
  assert.match(ok(run('start')), /^NEW/)
  edit({ price: '$5 / $25' })
  ok(save('First update'))
  assert.equal(prs().length, 1)
  assert.equal(prs()[0].draft, true)
  assert.deepEqual(prs()[0].labels, ['automated', 'frontier-scan', 'ai-currency'])

  // The next run is a new container. Meanwhile main has moved on.
  freshClone()
  writeFileSync(join(work, 'other.txt'), 'new on main')
  git(work, 'add', '-A'); git(work, 'commit', '-qm', 'main moves'); git(work, 'push', '-q', 'origin', 'main')
  assert.match(ok(run('start')), /^CONTINUE: PR 200/)
  assert.match(readFileSync(join(work, 'docs/frontier-snapshot.md'), 'utf8'), /\$5 \/ \$25/)
  edit({ price: '$6 / $30' })
  ok(save('Second update', 'Both changes'))
  assert.equal(prs().length, 1)
  assert.equal(prs()[0].title, 'Second update')
  assert.equal(prs()[0].body, 'Both changes')
  assert.match(git(remote, 'show', `frontier-scan/auto-${today}:docs/frontier-snapshot.md`), /\$6 \/ \$30/)
  assert.equal(git(remote, 'show', `frontier-scan/auto-${today}:other.txt`), 'new on main')
  assert.doesNotMatch(git(remote, 'show', 'main:docs/frontier-snapshot.md'), /\$6/)
})

test('a merged PR is not reopened: the next run gets a new branch', () => {
  ok(run('start')); edit({ price: '$5 / $25' }); ok(save('First update'))
  setPrs(prs().map((pr) => ({ ...pr, state: 'closed' })))
  freshClone()
  assert.match(ok(run('start')), new RegExp(`auto-${today}-2, from main`))
})

test('it starts from a checkout that has no record of the remote branches', () => {
  git(work, 'update-ref', '-d', 'refs/remotes/origin/main')
  assert.match(ok(run('start')), /^NEW[^]*version 6/)
})

test('a fork using the same branch name is ignored', () => {
  setPrs([{ number: 7, state: 'open', html_url: 'x', head: { ref: 'frontier-scan/auto-x', repo: { full_name: 'someone/proveit' } } }])
  assert.match(ok(run('start')), /^NEW/)
})

test('it stops if GitHub cannot say whether a PR is open', () => {
  setPrs('down')
  stopped(run('start'), /returned 503/)
})

test('it stops, and leaves a clean checkout, when the PR conflicts with main', () => {
  ok(run('start')); edit({ price: '$5 / $25' }); ok(save('First update'))
  freshClone()
  edit({ price: '$9 / $45' }); git(work, 'commit', '-qam', 'main edits the same line'); git(work, 'push', '-q', 'origin', 'main')
  stopped(run('start'), /PR 200 conflicts with main/)
  assert.equal(git(work, 'status', '--porcelain'), '')
})

test('it refuses status changes, other files, a lost section, an empty update and main', () => {
  stopped(save('On main'), /Run start first/)
  ok(run('start'))
  stopped(save('Nothing'), /nothing to save/)
  writeFileSync(join(work, 'docs/frontier-snapshot.md'), snapshot().replace('A signal |\n', 'A signal |\nNew category | Closed | x\n'))
  stopped(save('Row with no leading bar'), /section 3 categories/)
  edit({ state: 'Closed' })
  stopped(save('Status'), /section 3 categories or statuses changed/)
  writeFileSync(join(work, 'docs/frontier-snapshot.md'), snapshot().replace('## 5. Tooling', ''))
  stopped(save('Section'), /sections 1 to 6/)
  edit({ price: '$5 / $25' })
  writeFileSync(join(work, 'agents.md'), 'x')
  stopped(save('Other file'), /agents\.md/)
  assert.deepEqual(prs(), [])
  assert.equal(git(remote, 'branch', '--list', 'frontier-scan/*'), '')
})

test('only the script may commit, so nothing can slip into the history', () => {
  ok(run('start'))
  edit({ price: '$5 / $25' })
  writeFileSync(join(work, 'agents.md'), 'x'); git(work, 'add', '-A'); git(work, 'commit', '-qm', 'adds a file')
  git(work, 'rm', '-q', 'agents.md'); git(work, 'commit', '-qm', 'removes it again')
  stopped(save('Hidden in history'), /commits this script did not make/)
  assert.deepEqual(prs(), [])
  stopped(run('start'), /never pushed/)
  // The command in the message gets it going again.
  git(work, 'reset', '-q', 'refs/frontier/last')
  ok(save('Fixed'))
  assert.doesNotMatch(git(remote, 'log', '--name-only', '--format=%s', `main..frontier-scan/auto-${today}`), /agents\.md/)
})

test('a file that is staged and then restored is still caught', () => {
  ok(run('start'))
  edit({ price: '$5 / $25' })
  writeFileSync(join(work, 'helper-copy.py'), 'x'); git(work, 'add', 'helper-copy.py')
  git(work, 'restore', '--worktree', '--source=HEAD', 'helper-copy.py')
  stopped(save('Staged'), /helper-copy\.py/)
})

test('a failed label is added by the next save', () => {
  ok(run('start')); edit({ price: '$5 / $25' }); ok(save('First update'))
  setPrs(prs().map((pr) => ({ ...pr, labels: [] })))
  ok(save('First update'))
  assert.equal(prs()[0].labels.length, 3)
})

test('the real snapshot passes the checks the helper makes', () => {
  copyFileSync(fileURLToPath(new URL('../docs/frontier-snapshot.md', import.meta.url)), join(work, 'docs/frontier-snapshot.md'))
  git(work, 'commit', '-qam', 'real snapshot'); git(work, 'push', '-q', 'origin', 'main')
  ok(run('start'))
  const file = join(work, 'docs/frontier-snapshot.md')
  const real = readFileSync(file, 'utf8')
  // Find the first section 3 row rather than quoting it, because the monitor edits this file.
  const row = real.slice(real.indexOf('## 3. ')).match(/^\|-.*\n(\|.*)$/m)[1]
  const cells = row.split('|')
  cells[2] = ' **Something else** '
  writeFileSync(file, real.replace(row, cells.join('|')))
  stopped(save('Status'), /statuses changed/)
  writeFileSync(file, real.replace('## 2. ', 'A new line\n\n## 2. '))
  ok(save('New line'))
})
