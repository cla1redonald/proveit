// Rules shared by the factory line (factory/line) and its CI gate (check-factory-evidence.mjs), so the
// two cannot drift apart. No imports: the installer copies this file next to the gate.

// Paths no thread may name and no patch may touch, in any repo. Matched case-insensitively, because
// macOS and Windows checkouts are.
export const PROTECTED = [
  /^\.github\//, /^\.shipit-gates\//, /(^|\/)\.claude(-plugin)?\//, /^\.factory\//, /(^|\/)\.vscode\//, /(^|\/)\.husky\//,
  /(^|\/)\.git(\/|$)/, /(^|\/)\.git(attributes|modules|ignore)$/, /(^|\/)\.(npmrc|yarnrc(\.yml)?|nvmrc|mcp\.json)$/,
  /(^|\/)(claude|agents|gemini|skill|mandatory)(\.local)?\.md$/, /(^|\/)\.cursor\//, /(^|\/)\.cursorrules$/, /^(hooks|agents|gates)\//, /(^|\/)codeowners$/,
  /(^|\/)\.env(\.|$)/, /(^|\/)(package|package-lock|npm-shrinkwrap)\.json$/, /(^|\/)(yarn|pnpm-lock|bun)\.(lock|lockb|yaml)$/,
  /(^|\/)(next|vitest|vite|jest|playwright|eslint|babel|postcss|tailwind)[^/]*\.(config|setup|workspace)\.[a-z]+$/,
  /(^|\/)(tsconfig[^/]*\.json|vercel\.(json|ts)|factory\.config\.json|makefile|dockerfile)$/,
].map((re) => new RegExp(re.source, 'i'));
export const isProtected = (path, config) =>
  PROTECTED.some((re) => re.test(path)) || (config.protected ?? []).some((p) => new RegExp(p, 'i').test(path));

// How a criterion can be proven, and which of those is by a test. The others are seen in the running app, on the
// deployed site, or by Claire.
export const VERIFIERS = ['unit', 'e2e', 'eval', 'runtime', 'smoke', 'authed-smoke', 'manual'];
export const TESTED = new Set(['unit', 'e2e', 'eval']);
export const DOCS_RE = '^(README\\.md|HISTORY\\.md|CHANGELOG\\.md|docs/)';
export const TEST_RE = '(\\.(test|spec)\\.[A-Za-z0-9]+$|(^|/)(__tests__|__mocks__|__snapshots__)/)';
// Records of the past. They were true when written, so nothing later makes them stale.
export const isRecord = (path) => /(^|\/)(history|changelog)\.mdx?$|^docs\/(plans|specs|gameplans|pilot)\//i.test(path);
// Docs a fix round may correct when the review shows the change made them untrue, even if the plan did not name
// them. A fixed list, whatever docs_re says: Markdown anywhere else may be a prompt or a fixture, which is code.
const PLAIN_DOCS = /^docs\/|(^|\/)readme\.md$|^(architecture|contributing|deployment|development|faq|install|roadmap|security|setup|testing|troubleshooting|usage)\.md$/i;
export const isPlainDoc = (path, config) =>
  /\.md$/i.test(path) && PLAIN_DOCS.test(path) && !isRecord(path) && !isProtected(path, config) && !new RegExp(config.test_re ?? TEST_RE).test(path);

// test_files is one command, or a list of {match, command} tried in order against each test's path.
export const testRules = (config) => (typeof config.test_files === 'string' ? [{ match: '', command: config.test_files }] : config.test_files);
export const ruleFor = (config, path) => testRules(config).find((r) => new RegExp(r.match).test(path)) ?? null;
const quote = (p) => `'${p.replaceAll("'", "'\\''")}'`;
export function testCommand(config, paths, junit) {
  const groups = new Map();
  for (const p of paths) {
    const r = ruleFor(config, p);
    if (!r) throw new Error(`No test_files command matches ${p}.`);
    groups.set(r.command, [...(groups.get(r.command) ?? []), quote(p)]);
  }
  return [...groups].map(([command, files]) => command.replaceAll('{files}', () => files.join(' ')).replaceAll('{junit}', () => quote(junit))).join(' && ');
}

// Reads a JUnit file into [{name, state}]. A name includes the describe blocks around it, but not the
// test file's own path, which runners use as the name when a file fails to load.
export function readJunit(xml, file) {
  // What a test printed goes first, in one pass with the comments, since it may hold either one's marks.
  const own = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, (m) => (m.startsWith('<!--') ? m : '')), text = own.replace(/<!--[\s\S]*?-->/g, '');
  const cases = [], suites = [];
  let cur = null;
  // Runners write the path in full, from the repo's root, or from the app's own folder ("tests/a.test.ts" for
  // "web/tests/a.test.ts"). Read as a test's name, a file that failed to load would look like a test that later went missing.
  const isFile = (n) => n === file || n.endsWith(`/${file}`) || (n !== '' && file.endsWith(`/${n}`));
  for (const m of text.matchAll(/<(\/?)(testsuite|testcase|failure|error|skipped)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const [, close, tag, attrs] = m, single = attrs.trimEnd().endsWith('/');
    const name = (attrs.match(/\sname="([^"]*)"/)?.[1] ?? '').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
    if (tag === 'testsuite') { if (close) suites.pop(); else if (!single) suites.push(isFile(name) ? '' : name); }
    else if (tag === 'testcase') { if (close) cur = null; else { cur = { name: isFile(name) ? '' : [...suites.filter(Boolean), name].join(' > '), state: 'passed' }; cases.push(cur); if (single) cur = null; } }
    else if (cur && !close) cur.state = tag === 'skipped' ? 'skipped' : 'failed';
  }
  // Node writes a test that has subtests as a suite, with no sign that it was skipped or marked todo. Only the totals
  // at the end of its report show it, so each one missing from the cases is added without a name.
  const total = (w) => Number([...own.matchAll(new RegExp(`<!-- ${w} (\\d+) -->`, 'g'))].at(-1)?.[1] ?? 0);
  for (let n = total('skipped') + total('todo') - cases.filter((c) => c.state === 'skipped').length; n > 0; n--) cases.push({ name: '', state: 'skipped' });
  return cases;
}
export const names = (testCase, criterion) => new RegExp(`\\b${criterion}\\b`).test(testCase.name);
