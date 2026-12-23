/**
 * Progress report: roadmap phases, route quality and the regression suite in one view.
 *
 *   npm run progress
 *
 * Runs the whole vitest suite with the JSON reporter, then groups results:
 *  - files named `phase-N…` count toward roadmap phase N (passing / failing / todo)
 *  - everything else is the regression suite for established code
 * and adds the engine's agreement with the reference checkout chart.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { chartAgreement } from '@dft/core';
import baseline from '../packages/core/test/quality/baseline.json' with { type: 'json' };

interface Assertion { status: 'passed' | 'failed' | 'todo' | 'skipped' | 'pending' | 'disabled'; fullName: string }
interface FileResult { name: string; assertionResults: Assertion[] }
interface Report { testResults: FileResult[] }

const PHASES: Record<number, string> = {
  0: 'Core engine',
  1: 'Checkout trainer MVP',
  2: 'Personalisation',
  3: 'Transitions',
  4: 'Probabilistic engine',
  5: 'X01 & training games',
  6: 'Whole legs & real scatter',
  7: 'Profiles & insights',
  8: 'Where your darts land',
  9: '121 checkout ladder',
  10: 'Automatic backup',
  11: 'Training plan & doubles',
  12: 'Scoring trainer',
  13: 'Goals, streaks & bests',
  14: 'Around the Clock variants',
  15: 'Routes from your doubles',
  16: 'Finish map',
  17: 'Trend charts',
  18: 'Session cache',
  19: 'Press and drag on the board',
  20: 'Simulated checkouts',
  21: 'Compare two periods',
  22: 'Your board',
  23: 'Visit and dart breakdown',
  24: 'Session curve',
  25: 'CSV export',
  26: 'Where to aim map',
  27: 'Heatmap of your darts',
  28: 'Your legs',
  29: 'Camera input',
  30: 'Leg timeline',
  31: 'Safe saving & faster leg engine',
  32: 'True preview & less work per page',
  33: 'Tablet landscape layout',
  34: 'Screen stays on, camera reconnects',
  35: 'Finish duel',
  36: 'Every game counts, with the right aim',
  37: 'Every analysis leads to practice',
  38: 'One plan panel in every finishing mode',
  39: 'Quicker restarts',
  40: 'Cricket: aim, computer, profiles, bests',
  41: 'Achievements',
};

const root = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'dft-progress-'));
const out = join(dir, 'report.json');
try {
  execFileSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${out}`], { cwd: root, stdio: 'ignore' });
} catch {
  // vitest exits non-zero when tests fail; the report is still written.
}
const report = JSON.parse(readFileSync(out, 'utf8')) as Report;
rmSync(dir, { recursive: true, force: true });

const tty = process.stdout.isTTY;
const col = (code: string) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = col('32'), red = col('31'), dim = col('2'), bold = col('1'), yellow = col('33');
const bar = (done: number, total: number, width = 20) => {
  const n = total ? Math.round((done / total) * width) : 0;
  return green('█'.repeat(n)) + dim('░'.repeat(width - n));
};

type Tally = { passed: number; failed: number; todo: number; failures: string[] };
const blank = (): Tally => ({ passed: 0, failed: 0, todo: 0, failures: [] });
const phases = new Map<number, Tally>();
const regression = blank();

for (const file of report.testResults) {
  const rel = relative(root, file.name);
  const m = /phase-(\d+)/.exec(rel);
  const t = m ? (phases.get(Number(m[1])) ?? phases.set(Number(m[1]), blank()).get(Number(m[1]))!) : regression;
  for (const a of file.assertionResults) {
    if (a.status === 'passed') t.passed++;
    else if (a.status === 'failed') { t.failed++; t.failures.push(`${rel}: ${a.fullName}`); }
    else t.todo++;
  }
}

console.log(bold('\nDFT progress\n'));
console.log(bold('Roadmap'));
for (const [n, name] of Object.entries(PHASES)) {
  const t = phases.get(Number(n)) ?? blank();
  const total = t.passed + t.failed + t.todo;
  const state = total === 0 ? dim('no specs') : t.failed ? red('failing') : t.todo === 0 ? green('done') : t.passed ? yellow('in progress') : dim('planned');
  console.log(
    `  Phase ${n}  ${name.padEnd(25)} ${bar(t.passed, total)} ${String(t.passed).padStart(2)}/${total}` +
      `${t.failed ? red(`  ${t.failed} failing`) : ''}  ${state}`,
  );
}

const q = chartAgreement();
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(bold('\nRoute quality'));
console.log(`  Agreement with reference chart  ${bar(q.matched, q.total)} ${pct(q.rate)} (${q.matched}/${q.total})  baseline ${pct(baseline.chartAgreement)}`);
console.log(dim(`  Disagreements: ${q.mismatches.slice(0, 8).map((m) => `${m.score} ${m.engine}`).join(' · ')}${q.mismatches.length > 8 ? ' …' : ''}`));

console.log(bold('\nRegression suite (established code)'));
const rTotal = regression.passed + regression.failed;
console.log(`  ${regression.failed ? red(`${regression.failed} failing`) : green('all passing')}  ${regression.passed}/${rTotal} tests`);

const failures = [...regression.failures, ...[...phases.values()].flatMap((t) => t.failures)];
if (failures.length) {
  console.log(bold(red('\nFailing')));
  for (const f of failures.slice(0, 20)) console.log(red(`  ✗ ${f}`));
}
console.log('');
process.exitCode = failures.length ? 1 : 0; // todo specs never count as failures
