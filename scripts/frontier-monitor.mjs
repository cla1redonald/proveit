#!/usr/bin/env node
// Manage the live frontier-scan monitor: one agent, one schedule, both updated IN PLACE.
//
//   node scripts/frontier-monitor.mjs status    show the live settings and what recent runs cost (changes nothing)
//   node scripts/frontier-monitor.mjs apply     put main's instructions, the model, the cap and the token live
//   node scripts/frontier-monitor.mjs test      start one real run now and report what it cost
//   node scripts/frontier-monitor.mjs pause     stop scheduled runs (undo with: unpause)
//
// It asks for the Anthropic API key, and for apply the GitHub token, without showing them on screen. It never
// prints them or writes them to disk. ANTHROPIC_API_KEY and FRONTIER_GITHUB_TOKEN are used instead if they are
// already set. See docs/managed-agent-setup.md.

import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

export const AGENT_ID = 'agent_01FoF2hJGMYJ5cP6P9v1EbVe';
export const DEPLOYMENT_ID = 'depl_01Gpjjk7u7H8HJNDzgCDYtL4';
export const REPO = 'cla1redonald/proveit';
export const MODEL = 'claude-sonnet-5-6';
export const SCHEDULE = { type: 'cron', expression: '0 5 1,15 * *', timezone: 'UTC' };
// Hard cap per run, in US cents. Raising it, or running more often, needs Claire's approval.
export const BUDGET = { type: 'limit', max_list_cost: { amount: '500', currency: 'USD' } };
export const KICKOFF = 'Scheduled frontier scan. Follow your instructions from step 1.';

const INSTRUCTIONS = 'agents/frontier-scan-agent.md';
const HELPER = 'scripts/frontier_pr.py';

const dollars = (money) => (money?.amount == null ? 'unknown' : `$${(Number(money.amount) / 100).toFixed(2)}`);
const modelId = (agent) => agent.model?.id ?? agent.model;

async function collect(pages, limit = Infinity) {
  const items = [];
  for await (const item of pages) {
    items.push(item);
    if (items.length >= limit) break;
  }
  return items;
}

async function otherActiveSchedules(client) {
  const all = await collect(client.beta.deployments.list({ agent_id: AGENT_ID }));
  return all.filter((d) => d.id !== DEPLOYMENT_ID && d.status === 'active').map((d) => d.id);
}

async function github(fetchFn, githubToken, path, accept = 'application/vnd.github+json') {
  const res = await fetchFn(`https://api.github.com/repos/${REPO}${path}`, {
    headers: { Authorization: `Bearer ${githubToken}`, Accept: accept },
  });
  if (!res.ok) throw new Error(`GitHub returned ${res.status} for ${REPO}${path}. Nothing was changed.`);
  return res;
}

export async function status(client, log = console.log) {
  const agent = await client.beta.agents.retrieve(AGENT_ID);
  const live = await client.beta.deployments.retrieve(DEPLOYMENT_ID);
  log(`Schedule:   ${live.status}, ${live.schedule?.expression ?? 'none'} ${live.schedule?.timezone ?? ''}`);
  log(`Next run:   ${live.schedule?.upcoming_runs_at?.[0] ?? 'none'}`);
  log(`Cap:        ${live.budget ? `${dollars(live.budget.max_list_cost)} per run` : 'NONE'}`);
  log(`Agent:      ${modelId(agent)}, version ${agent.version} (the schedule uses version ${live.agent.version})`);
  const others = await otherActiveSchedules(client);
  if (others.length) log(`WARNING:    other active schedules use this agent: ${others.join(', ')}`);
  log('Recent runs:');
  const runs = await collect(client.beta.deploymentRuns.list({ deployment_id: DEPLOYMENT_ID }), 12);
  if (!runs.length) log('  none');
  for (const run of runs) {
    let detail = `failed to start: ${run.error?.type}`;
    if (run.session_id) {
      const session = await client.beta.sessions.retrieve(run.session_id).catch(() => null);
      detail = session ? `${dollars(session.usage?.list_cost)}, ${session.status}` : 'session could not be read';
    }
    log(`  ${run.created_at.slice(0, 10)}  ${detail}`);
  }
}

export async function apply(client, { githubToken, fetchFn = fetch, log = console.log }) {
  // Check everything first, so a refusal leaves the live monitor untouched.
  if (!githubToken?.startsWith('github_pat_')) {
    throw new Error('That is not a fine-grained GitHub token (they start with github_pat_). Nothing was changed.');
  }
  const repo = await github(fetchFn, githubToken, '');
  if (!(await repo.json()).permissions?.push) {
    throw new Error(`The GitHub token cannot write to ${REPO}. Nothing was changed.`);
  }
  // Ask for a PR from a random branch name that cannot exist, so no PR is made. GitHub answers 422 if the token may open PRs, 403 if it may not.
  const probe = await fetchFn(`https://api.github.com/repos/${REPO}/pulls`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${githubToken}`, Accept: 'application/vnd.github+json' },
    body: JSON.stringify({ title: 'Permission check', head: `permission-check-${randomUUID()}`, base: 'main' }),
  });
  if (probe.status !== 422) {
    throw new Error(`The GitHub token needs "Pull requests: read and write" (GitHub returned ${probe.status}). Nothing was changed.`);
  }
  const expires = repo.headers.get('github-authentication-token-expiration');
  // Only reviewed, merged instructions go live, and each run needs the helper script to be on main.
  const raw = 'application/vnd.github.raw';
  const system = await (await github(fetchFn, githubToken, `/contents/${INSTRUCTIONS}?ref=main`, raw)).text();
  if (!system.includes(HELPER)) {
    throw new Error('main does not have the new instructions yet. Merge the PR first. Nothing was changed.');
  }
  await github(fetchFn, githubToken, `/contents/${HELPER}?ref=main`);

  const agent = await client.beta.agents.retrieve(AGENT_ID);
  const live = await client.beta.deployments.retrieve(DEPLOYMENT_ID);
  if (live.archived_at) throw new Error('The schedule is archived and cannot be updated. Nothing was changed.');
  const others = await otherActiveSchedules(client);
  if (others.length) {
    throw new Error(`Other active schedules use this agent: ${others.join(', ')}. Pause them first. Nothing was changed.`);
  }
  const stored = [];
  for (const vaultId of live.vault_ids) {
    for (const credential of await collect(client.beta.vaults.credentials.list(vaultId))) {
      if (credential.auth?.secret_name === 'GITHUB_TOKEN' && !credential.archived_at) {
        stored.push({ vaultId, id: credential.id });
      }
    }
  }
  if (stored.length !== 1) throw new Error(`Expected one stored GITHUB_TOKEN, found ${stored.length}. Nothing was changed.`);

  // The schedule is pinned to an agent version, so these first two steps do not change what it runs.
  await client.beta.vaults.credentials.update(stored[0].id, {
    vault_id: stored[0].vaultId,
    auth: {
      type: 'environment_variable',
      secret_value: githubToken,
      networking: { type: 'limited', allowed_hosts: ['api.github.com'] },
    },
  });
  log('1/3 GitHub token replaced');
  await client.beta.agents.update(AGENT_ID, {
    version: agent.version,
    model: MODEL,
    system,
    description: 'Keeps one pull request with corrections to the ProveIt frontier snapshot.',
    tools: [{ type: 'agent_toolset_20260401', default_config: { enabled: true } }],
  });
  log('2/3 Instructions and model updated');
  await client.beta.deployments.update(DEPLOYMENT_ID, {
    agent: AGENT_ID, // re-pins the schedule to the version just made
    budget: BUDGET,
    schedule: SCHEDULE,
    initial_events: [{ type: 'user.message', content: [{ type: 'text', text: KICKOFF }] }],
    resources: [{
      type: 'github_repository',
      url: `https://github.com/${REPO}`,
      authorization_token: githubToken,
      mount_path: '/workspace/proveit',
      checkout: { type: 'branch', name: 'main' },
    }],
  });
  log('3/3 Schedule updated');

  // Read it back: a call that did not fail proves nothing.
  const newAgent = await client.beta.agents.retrieve(AGENT_ID);
  const updated = await client.beta.deployments.retrieve(DEPLOYMENT_ID);
  const problems = [];
  if (updated.budget?.max_list_cost?.amount !== BUDGET.max_list_cost.amount) problems.push('the cap is not set');
  if (updated.agent.version !== newAgent.version) problems.push('the schedule is on an old agent version');
  if (modelId(newAgent) !== MODEL) problems.push('the model did not change');
  if (newAgent.system?.trim() !== system.trim()) problems.push('the instructions did not change');
  if (updated.schedule?.expression !== SCHEDULE.expression || updated.schedule?.timezone !== SCHEDULE.timezone) problems.push('the schedule is wrong');
  if (problems.length) {
    throw new Error(`The live settings are wrong: ${problems.join('; ')}. Stop it with: node scripts/frontier-monitor.mjs pause`);
  }
  log(`\nLive settings checked. Cap: ${dollars(BUDGET.max_list_cost)} per run. The GitHub token expires: ${expires ?? 'no date given'}.`);
  if (updated.status !== 'active') {
    log(`The schedule is ${updated.status}. Start it with: node scripts/frontier-monitor.mjs unpause`);
  }
}

export async function unpause(client) {
  const live = await client.beta.deployments.retrieve(DEPLOYMENT_ID);
  if (live.budget?.max_list_cost?.amount !== BUDGET.max_list_cost.amount) {
    throw new Error('The schedule does not have the expected cap, so it stays as it is. Run apply first.');
  }
  const others = await otherActiveSchedules(client);
  if (others.length) throw new Error(`Other active schedules use this agent: ${others.join(', ')}. Pause them first.`);
  await client.beta.deployments.unpause(DEPLOYMENT_ID);
}

export async function test(client, { log = console.log, wait = 15_000, maxWaits = 160 } = {}) {
  const live = await client.beta.deployments.retrieve(DEPLOYMENT_ID);
  if (live.budget?.max_list_cost?.amount !== BUDGET.max_list_cost.amount) {
    throw new Error('The live schedule does not have the expected cap, so no run was started. Run apply first.');
  }
  log(`Starting one real run. It can spend up to about ${dollars(BUDGET.max_list_cost)}.`);
  const run = await client.beta.deployments.run(DEPLOYMENT_ID);
  if (!run.session_id) throw new Error(`The run did not start: ${run.error?.type}`);
  log(`Watch it: https://platform.claude.com/workspaces/default/sessions/${run.session_id}`);
  for (let i = 0; i < maxWaits; i += 1) {
    await new Promise((resolve) => { setTimeout(resolve, wait); });
    const session = await client.beta.sessions.retrieve(run.session_id);
    // A new session can read as idle before its first message starts work, so wait until it has spent something.
    const spent = Number(session.usage?.list_cost?.amount ?? 0);
    if (session.status === 'terminated' || (session.status === 'idle' && spent > 0)) {
      const events = await collect(client.beta.sessions.events.list(run.session_id));
      const reply = events.filter((e) => e.type === 'agent.message').at(-1);
      const reason = events.filter((e) => e.type === 'session.status_idle').at(-1)?.stop_reason?.type;
      log(`\nFinished: ${session.status} (${reason ?? 'no reason given'}). Cost: ${dollars(session.usage?.list_cost)}`);
      if (reason === 'budget_reached') log('It hit the cap before finishing. Check the PR for what it saved.');
      log((reply?.content ?? []).map((block) => block.text ?? '').join('') || 'It left no final message.');
      return;
    }
  }
  log('Still running. Use the link above, or the status command later.');
}

function askHidden(question) {
  if (!process.stdin.isTTY) throw new Error(`${question} is needed, and there is no terminal to ask in.`);
  process.stdout.write(`${question} (hidden, then Enter): `);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const reader = createInterface({ input: process.stdin, output: silent, terminal: true });
  return new Promise((resolve, reject) => {
    reader.question('', (answer) => {
      reader.close();
      process.stdout.write('\n');
      if (answer.trim()) resolve(answer.trim());
      else reject(new Error(`Nothing was entered for: ${question}. Nothing was changed. Run the command again.`));
    });
  });
}

async function main() {
  const command = process.argv[2];
  if (!['status', 'apply', 'test', 'pause', 'unpause'].includes(command)) {
    console.error('Usage: node scripts/frontier-monitor.mjs status | apply | test | pause | unpause');
    process.exit(2);
  }
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || await askHidden('Anthropic API key') });
  if (command === 'status') await status(client);
  if (command === 'apply') {
    const githubToken = process.env.FRONTIER_GITHUB_TOKEN || await askHidden('GitHub token for ProveIt');
    await apply(client, { githubToken });
  }
  if (command === 'test') await test(client);
  if (command === 'pause' || command === 'unpause') {
    if (command === 'pause') await client.beta.deployments.pause(DEPLOYMENT_ID);
    else await unpause(client);
    console.log(`The schedule is now ${(await client.beta.deployments.retrieve(DEPLOYMENT_ID)).status}.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`✗ ${error.message}`);
    process.exit(1);
  });
}
