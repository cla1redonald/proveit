#!/usr/bin/env node
// Factory evidence gate (no LLM, no secrets). The CI half of the factory's scope fence and test freeze.
//
// On a factory/* branch it checks, from git and by running the tests in a scratch copy, that:
//   1. every changed file is one this run's plan names, or an existing doc the review found out of date, and none is protected
//   2. the tests are the ones committed before the code
//   3. each test file that proves a criterion FAILS without the code and PASSES with it, and for every criterion a test should
//      prove, a test carrying that criterion's ID really ran and passed
// It reads each test by name from the runner's JUnit report: an exit code alone can hide a test that never ran.
//
// The code under test runs as the same user as this check, so code written to cheat could forge its own
// results. Reading the change is the guard against that.
// It also cannot tell whether an assertion is a good one, or whether run.json is the plan Claire approved.
// run.json travels on the branch, so anyone who can push to the repo could write one. The agents cannot push.
//
// Usage: check-factory-evidence.mjs <checkout of the PR head> <base ref> <branch name>
import { spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { TESTED, TEST_RE, VERIFIERS, isPlainDoc, isProtected, names, readJunit, ruleFor, testCommand } from './factory-rules.mjs';

const [dir, baseRef, branch] = process.argv.slice(2);
const git = (...a) => { const r = spawnSync('git', ['-C', dir, '-c', 'core.quotePath=false', ...a], { maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: r.stdout.toString(), err: r.stderr.toString() }; };
const must = (...a) => { const r = git(...a); if (!r.ok) fail(`git ${a[0]} failed: ${r.err.trim()}`); return r.out; };
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const notable = [];
const scratch = [];
// The code under test prints to this log too. Until the token is printed again, GitHub ignores anything in it that
// looks like a command, so a test cannot write the notice this check ends with. The token never reaches a child.
const hush = process.env.GITHUB_ACTIONS ? randomBytes(24).toString('hex') : null;
if (hush) console.log(`::stop-commands::${hush}`);
// Commands are switched back on once, on every way out, so a later command in the same step is not lost.
let muted = Boolean(hush);
const unmute = () => { if (muted) { muted = false; console.log(`::${hush}::`); } };
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'factory-gate-')); scratch.push(d); return d; };
const finish = (code) => { for (const d of scratch) rmSync(d, { recursive: true, force: true }); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Factory evidence\n\n${lines.join('\n')}\n`); unmute(); process.exit(code); };
function fail(m) { say(`- FAIL: ${String(m).replace(/[\r\n]+/g, ' ').slice(0, 800)}`); finish(1); }
const json = (ref, path) => { const r = git('show', `${ref}:${path}`); if (!r.ok) fail(`${path} is missing at ${ref}.`); try { return JSON.parse(r.out); } catch { return fail(`${path} is not valid JSON.`); } };

if (!dir || !baseRef || !branch) { console.error('usage: check-factory-evidence.mjs <dir> <base ref> <branch>'); process.exit(2); }
if (!/^factory\//.test(branch)) { say('Not a factory branch: nothing to check.'); finish(0); }
const id = branch.slice('factory/'.length);
if (!/^[a-z0-9][a-z0-9-]{3,70}$/.test(id)) fail('The branch name is not a run id.');

const run = json('HEAD', `.factory/${id}/run.json`);
const sha = (s) => /^[0-9a-f]{40}$/.test(s ?? '');
const plain = (p) => typeof p === 'string' && /^[A-Za-z0-9._@()[\]+ /-]+$/.test(p) && !/^[-/]/.test(p) && !p.split('/').includes('..');
if (run.run !== id || !sha(run.base) || !Array.isArray(run.threads) || !run.threads.length) fail('run.json does not match this branch.');
for (const t of run.threads) if (!sha(t.red) || ![...t.files, ...t.tests].every(plain) || !t.tests.length || !Array.isArray(t.proves) || !t.proves.length || !t.proves.every((x) => /^AC\d+$/.test(x?.criterion) && t.tests.includes(x.file))) fail(`run.json: thread ${t.id} is malformed.`);
// Every criterion a test should prove has to be claimed by one. Below, only claimed criteria are checked.
if (!Array.isArray(run.criteria) || !run.criteria.length || !run.criteria.every((c) => /^AC\d+$/.test(c?.id) && VERIFIERS.includes(c.verifier))) fail('run.json: criteria are missing or malformed.');
const claimed = new Set(run.threads.flatMap((t) => t.proves.map((x) => x.criterion))), untested = run.criteria.filter((c) => TESTED.has(c.verifier) && !claimed.has(c.id)).map((c) => c.id);
const unknown = [...claimed].filter((x) => !run.criteria.some((c) => c.id === x));
if (unknown.length) fail(`A test claims to prove ${unknown.join(', ')}, which is not one of the run's criteria.`);
if (untested.length) fail(`No test claims to prove ${untested.join(', ')}.`);
if (!git('merge-base', '--is-ancestor', run.base, baseRef).ok) fail('The run did not start from a commit on the base branch.');
// The commands are the ones on the base branch when the run started. Newer protected paths count too.
const config = json(run.base, 'factory.config.json');
const guards = [config, json(baseRef, 'factory.config.json')];
// A test listed as code would skip the freeze below. The line refuses such a plan; this does not take its word for it.
for (const t of run.threads) for (const p of t.files) if (guards.some((c) => new RegExp(c.test_re ?? TEST_RE).test(p))) fail(`${t.id}: ${p} is a test, but the plan lists it as code.`);
// The other way round, code listed as a test could be saved with the tests.
for (const t of run.threads) for (const p of t.tests) if (!new RegExp(config.test_re ?? TEST_RE).test(p)) fail(`${t.id}: ${p} is not a test, but the plan lists it as one.`);

// 1. Scope. Compared with where the base branch and this one last met, so merging main in stays clean.
const docs = run.docs ?? [];
if (!Array.isArray(docs) || !docs.every((p) => plain(p) && guards.every((c) => isPlainDoc(p, c)))) fail('run.json: docs may only list plain docs.');
for (const p of docs) if (!git('cat-file', '-e', `${run.base}:${p}`).ok || !git('cat-file', '-e', `HEAD:${p}`).ok) fail(`run.json: ${p} is listed as a corrected doc, so it must exist before and after.`);
const allowed = new Set([...run.threads.flatMap((t) => [...t.files, ...t.tests]), ...docs]), evidence = [`.factory/${id}/run.json`, `.factory/${id}/spec.md`];
const mergeBase = must('merge-base', baseRef, 'HEAD').trim();
const changed = must('diff', '--name-only', '--no-renames', '-z', mergeBase, 'HEAD').split('\0').filter(Boolean);
const outside = changed.filter((p) => !evidence.includes(p)).filter((p) => !allowed.has(p) || guards.some((c) => isProtected(p, c)));
if (outside.length) fail(`Changed outside this run's plan: ${outside.join(', ')}`);
say(`- Scope: ${changed.length} files changed, all in this run's plan${docs.length ? ` or docs corrected after review: ${docs.join(', ')}` : ''}.`);

// 2. Freeze.
const blob = (ref, p) => must('ls-tree', '-z', ref, '--', p).split(/\s+/)[2] ?? null;
for (const t of run.threads) {
  if (!git('merge-base', '--is-ancestor', t.red, 'HEAD').ok) fail(`${t.id}: its red commit is not part of this branch.`);
  // Tests and nothing else, and none of this thread's code in the commits before it either. With the code already
  // there, "fails without the code" would not be what the run below shows. A file it shares may have been changed
  // first by a thread whose own tests were saved earlier.
  const between = (from) => must('diff', '--name-only', '--no-renames', '-z', from, t.red).split('\0').filter(Boolean);
  const extra = between(`${t.red}^`).filter((p) => !t.tests.includes(p));
  if (extra.length) fail(`${t.id}: its red commit changes more than its tests: ${extra.join(', ')}`);
  const others = new Set(run.threads.filter((x) => x.red !== t.red && git('merge-base', '--is-ancestor', x.red, t.red).ok).flatMap((x) => x.files)), known = new Set(run.threads.flatMap((x) => x.tests));
  const early = between(run.base).filter((p) => !known.has(p) && !others.has(p));
  if (early.length) fail(`${t.id}: code was changed before its tests were saved: ${early.join(', ')}`);
  for (const p of t.tests) { const then = blob(t.red, p); if (!then || then !== blob('HEAD', p)) fail(`${t.id}: ${p} changed after the tests were frozen.`); }
}
say(`- Freeze: ${run.threads.flatMap((t) => t.tests).length} test files are unchanged since before the code was written.`);

// 3. Red, then green, one test file at a time. Every run gets its own copy of a freshly installed clone, so
// nothing a test leaves behind can reach the next run.
const head = must('rev-parse', 'HEAD').trim(), pristine = join(temp(), 'work');
const inDir = (cwd, ...a) => { const r = spawnSync('git', ['-C', cwd, '-c', 'core.hooksPath=/dev/null', ...a]); if (r.status !== 0) fail(`git ${a[0]} failed: ${r.stderr.toString().trim()}`); };
const sh = (cwd, cmd) => {
  console.log(`$ ${cmd}`);
  const env = { ...process.env, TMPDIR: temp() }; delete env.NODE_TEST_CONTEXT; delete env.GITHUB_STEP_SUMMARY;
  // The tests never hold this check's own output, so nothing they leave running can print after the commands are
  // switched back on: they write to a file, which is printed while commands are still off. What they leave in their
  // process group is stopped as well.
  const log = join(temp(), 'log'), fd = openSync(log, 'w');
  const r = spawnSync('bash', ['-c', cmd], { cwd, stdio: ['ignore', fd, fd], timeout: 15 * 60_000, killSignal: 'SIGKILL', env, detached: true });
  try { process.kill(-r.pid, 'SIGKILL'); } catch { /* already gone */ }
  closeSync(fd); process.stdout.write(readFileSync(log));
  return r.status;
};
const test = (commit, file) => {
  const work = join(temp(), 'work');
  if (spawnSync('cp', ['-a', pristine, work], { stdio: 'inherit' }).status !== 0) fail('Could not copy the installed tree.');
  inDir(work, 'checkout', '--quiet', '--force', '--detach', commit);
  const junit = join(temp(), 'junit.xml'), exit = sh(work, testCommand(config, [file], junit));
  const cases = existsSync(junit) ? readJunit(readFileSync(junit, 'utf8'), file) : [];
  rmSync(work, { recursive: true, force: true });
  return { exit, cases };
};
if (spawnSync('git', ['clone', '--quiet', '--no-checkout', resolve(dir), pristine], { stdio: 'inherit' }).status !== 0) fail('Could not make a scratch copy.');
inDir(pristine, 'checkout', '--quiet', '--force', '--detach', head);
if (config.install !== '' && sh(pristine, config.install ?? 'npm ci --ignore-scripts') !== 0) fail('Dependencies did not install.');
for (const t of run.threads) for (const file of t.tests) {
  if (!ruleFor(config, file)) fail(`${t.id}: no test_files command in factory.config.json matches ${file}.`);
  const want = [...new Set(t.proves.filter((x) => x.file === file).map((x) => x.criterion))];
  const red = test(t.red, file), green = test(head, file);
  if (green.exit === null) fail(`${t.id}: ${file} did not finish.`);
  // Every test that ran before the code must still be there, by name or as the parent of others: a test that
  // failed before it reached its subtests is reported by itself, and later only through them. A nameless case is only the runner reporting the file.
  const gone = red.cases.filter((c) => c.name && !green.cases.some((g) => g.name === c.name || g.name.startsWith(`${c.name} > `))).map((c) => c.name);
  if (gone.length) fail(`${t.id}: ${file} no longer reports ${gone.length} of its tests, for example "${gone[0]}".`);
  // A file that contains tests has to report at least one by name. This also covers tests that could not load
  // before the code and end the process early after it.
  if (!want.length && /(?<![.\w$])(test|it)\s*(\.\w+\s*)*\(/.test(must('cat-file', 'blob', `HEAD:${file}`)) && !green.cases.some((c) => c.name && c.state === 'passed')) fail(`${t.id}: ${file} contains tests, but none was reported as run and passed.`);
  // A helper, a fixture, or tests that only pin existing behaviour: frozen above, and whatever tests it has must pass.
  if (!want.length && !green.cases.length) {
    say(`- ${t.id}: ${file} reported no tests${green.exit ? ` (exit ${green.exit})` : ''}, so nothing here checks it by itself.`);
    if (green.exit) notable.push(`${file} reported no tests and ended with an error, which is normal for a helper and not for a test file`);
    continue;
  }
  if (green.exit !== 0 || green.cases.some((c) => c.state === 'failed')) fail(`${t.id}: ${file} does not pass (exit ${green.exit}).`);
  const skipped = green.cases.filter((c) => c.state === 'skipped').map((c) => c.name);
  if (skipped.length) {
    const before = blob(run.base, file) ? test(run.base, file).cases.filter((c) => c.state === 'skipped').map((c) => c.name) : [];
    // Those without a name can only be counted.
    const nameless = (names) => names.filter((n) => !n).length;
    if (skipped.some((n) => n && !before.includes(n)) || nameless(skipped) > nameless(before)) fail(`${t.id}: ${file} has skipped tests.`);
  }
  if (!want.length) { say(`- ${t.id}: ${file} passes. The run does not claim it proves a criterion.`); continue; }
  for (const id of want) if (!green.cases.some((c) => c.state === 'passed' && names(c, id))) fail(`${t.id}: no test named ${id} ran and passed in ${file}.`);
  if (red.exit === 0) fail(`${t.id}: ${file} already passed before the code was written, so it proves nothing.`);
  if (red.exit === null || !red.cases.length) fail(`${t.id}: ${file} did not finish, or the runner reported no tests, at the red commit.`);
  const failed = want.filter((id) => red.cases.some((c) => c.state === 'failed' && names(c, id)));
  const held = want.filter((id) => !failed.includes(id) && red.cases.some((c) => c.state === 'passed' && names(c, id)));
  const unloaded = want.filter((id) => !failed.includes(id) && !held.includes(id));
  if (held.length) notable.push(`${held.join(', ')} already true before the code (${file})`);
  if (unloaded.length) notable.push(`${unloaded.join(', ')} could not run before the code existed, so read the assertions (${file})`);
  say(`- ${t.id}: ${file} fails without the code and passes with it.${failed.length ? ` Failed by name first: ${failed.join(', ')}.` : ''}${held.length ? ` Already true before the code: ${held.join(', ')}.` : ''}${unloaded.length ? ` Could not run before the code existed, so read the assertions: ${unloaded.join(', ')}.` : ''}`);
}
// Read back by `factory.mjs check`, so the limits of the proof reach the report and not only this log.
// One line, with nothing GitHub would read as a second command: test names and file names come from the pull request.
// Sent with the token in one write, so nothing still running can slip a line in between.
if (hush) { muted = false; console.log(`::${hush}::\n::notice title=Factory evidence::${(notable.join('; ') || 'every criterion failed by name before the code and passed after it').replace(/[\r\n]+/g, ' ').replace(/%/g, '%25').slice(0, 600)}`); }
finish(0);
