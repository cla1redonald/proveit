#!/usr/bin/env node
// Mutation testing (no LLM, no secrets): breaks the lines a factory run added, one small change at a time, and
// sees whether the thread's tests notice. For information only: it always exits 0, and it is never a gate
// (factory design R8). A survivor is a place to look, not a proven gap: some changes make no difference to
// behaviour. Works with any runner that writes JUnit, using the commands in factory.config.json.
//
// Usage: factory-mutate.mjs <checkout of the PR head> <base ref> <branch name>
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJunit, testCommand } from './factory-rules.mjs';

const LIMIT = { seconds: 480, max: 60 };
export const MUTABLE = /\.(m|c)?(j|t)sx?$/;

// Blanks out comments, strings and regex literals, keeping every offset, so only code is changed.
// Code inside a template's ${...} is kept.
export function mask(src) {
  const out = src.split(''), stack = [];
  const blank = (a, b) => { for (let i = a; i < b; i++) if (out[i] !== '\n') out[i] = ' '; };
  let i = 0, last = '';
  while (i < src.length) {
    const c = src[i], two = src.slice(i, i + 2);
    if (two === '//') { let j = src.indexOf('\n', i); if (j < 0) j = src.length; blank(i, j); i = j; continue; }
    if (two === '/*') { let j = src.indexOf('*/', i + 2); j = j < 0 ? src.length : j + 2; blank(i, j); i = j; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1; while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      // An apostrophe in JSX text has no partner on its line: leave it alone.
      if (src[j] === c) { blank(i, j + 1); i = j + 1; last = '"'; continue; }
      i++; continue;
    }
    if (c === '`' || (c === '}' && stack.at(-1) === '`')) {
      if (c === '}') stack.pop();
      let j = i + 1;
      while (j < src.length && src[j] !== '`' && src.slice(j, j + 2) !== '${') j += src[j] === '\\' ? 2 : 1;
      if (src[j] === '$') { blank(i, j + 2); stack.push('`'); i = j + 2; last = '('; } else { blank(i, j + 1); i = j + 1; last = '"'; }
      continue;
    }
    if (c === '/' && /[(,=:[!&|?{};\n]|^$/.test(last)) {
      let j = i + 1, set = false;
      while (j < src.length && src[j] !== '\n' && (set || src[j] !== '/')) { if (src[j] === '\\') j++; else if (src[j] === '[') set = true; else if (src[j] === ']') set = false; j++; }
      if (src[j] === '/') { blank(i, j + 1); i = j + 1; last = '"'; continue; }
    }
    if (c === '{') stack.push('{'); else if (c === '}') stack.pop();
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return out.join('');
}

const SWAPS = [
  [/===/g, '!=='], [/!==/g, '==='], [/(?<![=!<>])==(?!=)/g, '!='], [/!=(?!=)/g, '=='],
  [/<=/g, '<'], [/(?<!=)>=/g, '>'], [/(?<= )<(?= )/g, '<='], [/(?<= )>(?= )/g, '>='],
  [/&&/g, '||'], [/\|\|(?!=)/g, '&&'], [/(?<= )\+(?= )/g, '-'], [/(?<= )-(?= )/g, '+'],
  [/\btrue\b/g, 'false'], [/\bfalse\b/g, 'true'],
  [/(?<![\w.$#-])\d+(?![\w.])/g, (n) => String(Number(n) + 1)],
  [/(?<=\breturn )(?!undefined\b)[^;{(\n]+(?=;)/g, 'undefined'],
  [/(?<=\bif \()[^()\n]+(?:\([^()\n]*\)[^()\n]*)*(?=\))/g, 'false'],
];
const TYPES = /^\s*(import\b|export\s+(type|interface)\b|type\s+\w+.*=|interface\b|declare\b|@)/;

// Every place in these lines that can be changed: [{line, at, from, to}]
export function sites(src, lines) {
  const code = mask(src).split('\n'), raw = src.split('\n'), found = [];
  let start = 0;
  raw.forEach((text, i) => {
    if (lines.includes(i + 1) && !TYPES.test(code[i])) for (const [re, to] of SWAPS) for (const m of code[i].matchAll(re)) {
      const from = text.slice(m.index, m.index + m[0].length), next = typeof to === 'function' ? to(m[0]) : to;
      if (from !== next) found.push({ line: i + 1, at: start + m.index, from, to: next });
    }
    start += text.length + 1;
  });
  return found.sort((a, b) => a.at - b.at || a.from.length - b.from.length);
}
// An even spread, so a cap does not leave the end of the change untested.
export const spread = (list, max) => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.floor((i * list.length) / max)]));

// The code under test runs as it does in the evidence check: same user, no secrets, and never the summary file.
export function measure(repo, plan, log = () => {}) {
  const end = Date.now() + plan.seconds * 1000;
  const env = { ...process.env, CI: '1' }; delete env.NODE_TEST_CONTEXT; delete env.GITHUB_STEP_SUMMARY; delete env.GITHUB_OUTPUT; delete env.GITHUB_ENV;
  // `ms` is for all of these tests together, and never runs past the end.
  const runTests = (tests, ms) => { const stop = Math.min(Date.now() + ms, end); return tests.map((t) => {
    rmSync(plan.junit, { force: true });
    const timeout = stop - Date.now(); if (timeout <= 0) return { late: true, cases: [] };
    // Its own process group, so a change that makes an endless loop does not leave the test runner behind.
    const r = spawnSync('bash', ['-c', t.command], { cwd: repo, timeout, killSignal: 'SIGKILL', env, stdio: 'ignore', detached: true });
    try { process.kill(-r.pid, 'SIGKILL'); } catch { /* already gone */ }
    return { late: r.error?.code === 'ETIMEDOUT', cases: existsSync(plan.junit) ? readJunit(readFileSync(plan.junit, 'utf8'), t.file).filter((c) => c.name) : [] };
  }); };
  const passed = (rs) => rs.flatMap((r, i) => r.cases.filter((c) => c.state === 'passed').map((c) => `${i} ${c.name}`));
  const out = { caught: 0, survived: [], invalid: 0, done: 0, notes: [] }, jobs = [];
  for (const g of plan.groups) {
    const t0 = Date.now(), first = runTests(g.tests, 120_000 * g.tests.length), base = passed(first), took = Date.now() - t0;
    if (first.some((r) => r.late)) { out.notes.push(`${g.id}: its tests did not finish in the time allowed, so nothing was measured.`); continue; }
    if (!base.length) { out.notes.push(`${g.id}: its tests did not pass before any change, so nothing was measured.`); continue; }
    for (const [file, lines] of Object.entries(g.files)) if (MUTABLE.test(file)) for (const s of sites(readFileSync(join(repo, file), 'utf8'), lines)) jobs.push({ ...s, file, g, base, timeout: took * 3 + 5000 });
  }
  const todo = spread(jobs, plan.max);
  Object.assign(out, { sites: jobs.length, planned: todo.length });
  for (const j of todo) {
    if (Date.now() + j.timeout > end) break;
    const path = join(repo, j.file), src = readFileSync(path, 'utf8');
    try {
      writeFileSync(path, src.slice(0, j.at) + j.to + src.slice(j.at + j.from.length));
      const rs = runTests(j.g.tests, j.timeout), now = passed(rs); let what = 'caught';
      if (rs.some((r) => r.late)) out.caught++;
      else if (!rs.some((r) => r.cases.length)) { out.invalid++; what = 'would not load'; }
      else if (j.base.every((n) => now.includes(n))) { out.survived.push({ file: j.file, line: j.line, from: j.from.slice(0, 80), to: j.to }); what = 'NOT NOTICED'; }
      else out.caught++;
      out.done++; log(`${j.file}:${j.line} ${j.from.slice(0, 80)} -> ${j.to}: ${what}`);
    } finally { writeFileSync(path, src); }
  }
  out.tested = out.caught + out.survived.length;
  return out;
}

export function summary(r) {
  const missed = r.planned - r.done, of = r.sites > r.planned ? ` (${r.planned} chosen out of ${r.sites} possible)` : '';
  if (r.tested) return `${r.caught} of ${r.tested} small breaking changes were caught by the tests${r.invalid ? `, ${r.invalid} would not load` : ''}${missed ? `, ${missed} not reached in time` : ''}${of}.`;
  const why = [...r.notes, r.invalid && `${r.invalid} small changes were tried and none would load.`, missed && `${missed} small changes were not reached in time.`].filter(Boolean);
  return `Nothing was measured. ${why.join(' ') || 'The change has no code this can alter.'}`;
}

const oneLine = (x) => String(x).replace(/[\r\n|`<>@]+/g, ' ').trim().slice(0, 80);
function main([dir, baseRef, branch]) {
  const lines = [], scratch = mkdtempSync(join(tmpdir(), 'factory-mutate-'));
  const say = (x) => { console.log(x); lines.push(x); };
  const git = (...a) => { const r = spawnSync('git', ['-C', dir, '-c', 'core.quotePath=false', ...a], { maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`git ${a[0]} failed: ${r.stderr.toString().trim()}`); return r.stdout.toString(); };
  try {
    if (!/^factory\/[a-z0-9][a-z0-9-]{3,70}$/.test(branch ?? '')) return console.log('Not a factory branch: nothing to measure.');
    const run = JSON.parse(git('show', `HEAD:.factory/${branch.slice(8)}/run.json`)), config = JSON.parse(git('show', `${run.base}:factory.config.json`));
    const work = join(scratch, 'work'), junit = join(scratch, 'junit.xml'), from = git('merge-base', baseRef, 'HEAD').trim();
    if (spawnSync('git', ['clone', '--quiet', resolve(dir), work], { stdio: 'inherit' }).status !== 0) throw new Error('Could not make a scratch copy.');
    if (config.install !== '' && spawnSync('bash', ['-c', config.install ?? 'npm ci --ignore-scripts'], { cwd: work, stdio: 'inherit', timeout: 10 * 60_000 }).status !== 0) throw new Error('Dependencies did not install.');
    const added = (file) => [...git('diff', '-U0', '--no-renames', '--no-ext-diff', from, 'HEAD', '--', file).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap((m) => Array.from({ length: Number(m[2] ?? 1) }, (_, i) => Number(m[1]) + i));
    const groups = run.threads.map((t) => ({ id: t.id, files: Object.fromEntries(t.files.filter((f) => MUTABLE.test(f) && existsSync(join(work, f))).map((f) => [f, added(f)])), tests: t.tests.map((file) => ({ file, command: testCommand(config, [file], junit) })) }));
    const r = measure(work, { ...LIMIT, junit, groups }, (x) => console.log(x));
    const text = summary(r);
    say(text); if (r.tested) r.notes.forEach(say);
    if (r.survived.length) { say(''); say('Not noticed. Some make no difference to behaviour, so read them before adding a test:'); say(''); }
    for (const x of r.survived.slice(0, 30)) say(`- ${oneLine(x.file)}:${x.line} \`${oneLine(x.from)}\` changed to \`${oneLine(x.to)}\``);
    console.log(`::notice title=Mutation test::${oneLine(text) === text ? text : text.replace(/[\r\n%]+/g, ' ')}`);
  } catch (e) { say(`Not run: ${String(e.message).replace(/\s+/g, ' ').slice(0, 400)}`); console.log('::notice title=Mutation test::Not run. See the job log.'); }
  finally {
    rmSync(scratch, { recursive: true, force: true });
    if (process.env.GITHUB_STEP_SUMMARY && lines.length) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Mutation test (for information, never blocks)\n\n${lines.join('\n')}\n`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
