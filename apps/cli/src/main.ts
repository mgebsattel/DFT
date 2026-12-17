#!/usr/bin/env node
/**
 * DFT command-line trainer: the phase-0 harness for validating @dft/core.
 *
 *   npm run dft -- explain 81 [--darts 2] [--out master] [--fav 16,20]
 *   npm run dft -- drill [--min 41 --max 100 | --score 81] [--mode quiz|board] [--rounds 10] [--hints]
 *   npm run dft -- table [--from 2 --to 170] [--darts 3]
 *   npm run dft -- bogeys [--out double]
 */
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import { parseArgs } from 'node:util';
import {
  bestRoute, bogeyNumbers, customProfile, describeBranch, explain, formatRoute, judgeRoute, label,
  maxCheckout, parseSegment, parseSegments, pickFinish, STANDARD_PROFILE, throwDart,
  type Explanation, type OutRule, type Route, type StrategyOptions,
} from '@dft/core';

// ─── tiny ANSI helpers (no dependencies) ─────────────────────────────────────────
const tty = stdout.isTTY;
const c = (code: string) => (s: string | number) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = c('1'), dim = c('2'), green = c('32'), red = c('31'), yellow = c('33'), cyan = c('36');

// ─── args ────────────────────────────────────────────────────────────────────────
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    darts: { type: 'string', default: '3' },
    out: { type: 'string', default: 'double' },
    fav: { type: 'string' },
    min: { type: 'string', default: '2' },
    max: { type: 'string', default: '170' },
    score: { type: 'string' },
    mode: { type: 'string', default: 'quiz' },
    rounds: { type: 'string', default: '10' },
    hints: { type: 'boolean', default: false },
    'with-bogeys': { type: 'boolean', default: false },
    from: { type: 'string', default: '2' },
    to: { type: 'string', default: '170' },
    alts: { type: 'string', default: '5' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const outRule = values.out as OutRule;
if (!['double', 'master', 'straight'].includes(outRule)) fail(`--out must be double, master or straight`);
const darts = int(values.darts, '--darts');
const profile = values.fav
  ? customProfile({ name: 'You', favouriteDoubles: values.fav.split(',').map((x) => int(x, '--fav')) })
  : STANDARD_PROFILE;
const opts: StrategyOptions = { outRule, profile };

function int(v: string | undefined, name: string): number {
  const n = Number(v);
  if (!Number.isInteger(n)) fail(`${name} must be a whole number`);
  return n;
}
function fail(msg: string): never {
  console.error(red(msg));
  process.exit(1);
}

// ─── rendering ───────────────────────────────────────────────────────────────────
const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(4);

function printExplanation(e: Explanation, alts = 5, withTree = true): void {
  console.log(bold(`\n${e.remaining}`) + dim(` · ${e.dartsLeft} dart${e.dartsLeft === 1 ? '' : 's'} · ${e.ctx.outRule} out · ${e.routeCount} legal routes`));
  if (!e.recommended) {
    console.log(red(`  No checkout with ${e.dartsLeft} dart${e.dartsLeft === 1 ? '' : 's'}.`));
    return;
  }
  console.log(`  Recommended: ${green(bold(formatRoute(e.recommended.route)))}`);
  if (e.reasons.length) {
    console.log(bold(`\n  Why ${formatRoute(e.recommended.route)} over ${formatRoute(e.alternatives[0]!.route)}:`));
    for (const r of e.reasons) console.log(`   • ${r.text}`);
  }
  const shown = [e.recommended, ...e.alternatives.slice(0, alts)];
  console.log(bold('\n  Route comparison') + dim('  (criterion scores 0–100%, total = weighted sum)'));
  const SHORT: Record<string, string> = {
    'fewest-darts': 'Darts', 'double-quality': 'Double', 'miss-tolerance': 'Misses',
    'target-size': 'Size', 'board-flow': 'Flow', preference: 'Fav',
  };
  const labels = e.recommended.breakdown.map((b) => SHORT[b.id] ?? b.label);
  console.log(dim(`   ${'Route'.padEnd(16)}${labels.map((l) => l.padStart(8)).join('')}   Total`));
  shown.forEach((r, i) => {
    const row = `   ${formatRoute(r.route).padEnd(16)}${r.breakdown.map((b) => pct(b.score).padStart(8)).join('')}   ${r.total.toFixed(2)}`;
    console.log(i === 0 ? green(row) : row);
  });
  console.log(dim(`   ${e.recommended.breakdown.map((b) => `${SHORT[b.id]} = ${b.label.toLowerCase()} ×${b.weight}`).join(' · ')}`));

  if (withTree) {
    console.log(bold('\n  If a dart misses') + dim('  (earlier darts assumed to hit)'));
    let lastIdx = -1;
    for (const b of e.missTree) {
      if (b.dartIndex !== lastIdx) {
        lastIdx = b.dartIndex;
        console.log(`   Dart ${b.dartIndex + 1}: aim ${cyan(label(b.aim))} on ${b.remainingBefore}`);
      }
      const plan = b.replan ? ` → ${b.replanIsNextVisit ? 'next visit: ' : ''}${yellow(formatRoute(b.replan))}` : '';
      const text = describeBranch(b).replace(`${label(b.aim)} `, '');
      const colour = b.result === 'bust' || b.result === 'no-finish' ? red : b.result === 'next-visit-finish' ? dim : (s: string) => s;
      console.log(`     ${colour(text)}${plan}`);
    }
  }
}

// ─── commands ────────────────────────────────────────────────────────────────────
async function cmdExplain(): Promise<void> {
  const n = int(positionals[1], 'score');
  printExplanation(explain(n, darts, opts, int(values.alts, '--alts')), int(values.alts, '--alts'));
}

function cmdTable(): void {
  const from = int(values.from, '--from'), to = int(values.to, '--to');
  console.log(dim(`Recommended routes, ${darts} darts, ${outRule} out`));
  const cells: string[] = [];
  for (let n = from; n <= to; n++) {
    const r = bestRoute(n, darts, opts);
    cells.push(`${String(n).padStart(3)} ${r ? formatRoute(r) : dim('—')}`.padEnd(tty && !r ? 27 : 20));
  }
  for (let i = 0; i < cells.length; i += 5) console.log(cells.slice(i, i + 5).join(''));
}

function cmdBogeys(): void {
  console.log(`Max checkout (${outRule} out): 3 darts ${bold(maxCheckout(outRule, 3))}, 2 darts ${maxCheckout(outRule, 2)}, 1 dart ${maxCheckout(outRule, 1)}`);
  console.log(`No 3-dart finish: ${bogeyNumbers(outRule, 3).join(', ')}`);
}

async function cmdDrill(): Promise<void> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: !!stdin.isTTY });
  // Read lines through the iterator (not rl.question) so piped input isn't dropped.
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q: string): Promise<string | null> => {
    rl.setPrompt(q); // via readline, so line editing (backspace, arrows) redraws the right prompt
    rl.prompt();
    const next = await lines.next();
    if (next.done) { stdout.write('\n'); return null; }
    if (!stdin.isTTY) stdout.write(`${next.value}\n`);
    const a = String(next.value).trim();
    return ['q', 'quit', 'exit'].includes(a.toLowerCase()) ? null : a;
  };
  const rounds = int(values.rounds, '--rounds');
  const next = () =>
    values.score
      ? int(values.score, '--score')
      : pickFinish({ min: int(values.min, '--min'), max: int(values.max, '--max'), dartsLeft: darts, outRule, excludeBogeys: !values['with-bogeys'] });
  const mode = values.mode;
  console.log(bold(`Checkout drill · ${mode === 'board' ? 'at the board' : 'quiz'} · ${darts} darts · ${outRule} out`) + dim('  (q to quit, ? for help)'));
  let played = 0, good = 0;

  try {
    for (let round = 1; round <= rounds; round++) {
      const score = next();
      const ok = mode === 'board' ? await boardRound(score, ask) : await quizRound(score, ask);
      if (ok === null) break;
      played++;
      if (ok) good++;
    }
  } finally {
    rl.close();
  }
  console.log(bold(`\n${good}/${played} ${mode === 'board' ? 'checked out' : 'recommended routes found'}`));
}

const HELP_INPUT = dim('  Enter darts like: T20 D16 S5 5 25 Bull Miss');

async function quizRound(score: number, ask: (q: string) => Promise<string | null>): Promise<boolean | null> {
  for (;;) {
    const a = await ask(`\n${bold(score)} ${dim(`(${darts} darts)`)} your route: `);
    if (a === null) return null;
    if (a === '?') { console.log(HELP_INPUT); continue; }
    const route = parseSegments(a);
    if (!route) { console.log(red('  Could not read that.') + HELP_INPUT); continue; }
    const v = judgeRoute(route, score, darts, opts);
    if (!v.legal) {
      console.log(red(`  ${formatRoute(route)} doesn't check out ${score} with ${darts} darts (${outRule} out).`));
      continue;
    }
    if (v.isRecommended) console.log(green(`  ✓ ${formatRoute(route)} is the recommended route.`));
    else {
      console.log(yellow(`  ${formatRoute(route)} works: ranked #${v.rank} of ${v.routeCount}.`) + ` Recommended: ${green(bold(formatRoute(v.recommended!.route)))}`);
      for (const r of v.reasons) console.log(`   • ${r.text}`);
    }
    const more = await ask(dim('  [enter] next · w = full explanation: '));
    if (more === null) return null;
    if (more.toLowerCase() === 'w') printExplanation(explain(score, darts, opts));
    return v.isRecommended;
  }
}

async function boardRound(score: number, ask: (q: string) => Promise<string | null>): Promise<boolean | null> {
  let remaining = score, left = darts;
  const thrown: string[] = [];
  const initial = bestRoute(score, darts, opts);
  console.log(`\n${bold(score)} ${dim(`(${darts} darts)`)}` + (values.hints && initial ? `  plan: ${cyan(formatRoute(initial))}` : ''));
  while (left > 0) {
    const a = await ask(`  dart ${darts - left + 1}: `);
    if (a === null) return null;
    if (a === '?') { console.log(HELP_INPUT); continue; }
    const seg = parseSegment(a);
    if (!seg) { console.log(red('  Could not read that.') + HELP_INPUT); continue; }
    const step = throwDart(remaining, left, seg, opts);
    thrown.push(label(seg));
    left = step.dartsLeft;
    if (step.result.kind === 'finished') {
      console.log(green(`  ✓ Checked out with ${thrown.length} dart${thrown.length === 1 ? '' : 's'}: ${thrown.join(' ')}`));
      summary(score, thrown, initial);
      return true;
    }
    if (step.result.kind === 'bust') {
      console.log(red(`  Bust. Back to ${score}.`));
      summary(score, thrown, initial);
      return false;
    }
    remaining = step.result.remaining;
    if (left > 0) {
      const plan = step.next?.recommended?.route;
      console.log(`  ${remaining} left` + (values.hints ? ` · ${plan ? `new plan: ${cyan(formatRoute(plan))}` : red('no finish this visit, set up a good leave')}` : ''));
    }
  }
  const leavePlan = bestRoute(remaining, 3, opts);
  console.log(yellow(`  Visit over: ${remaining} left`) + (leavePlan ? dim(` (next visit: ${formatRoute(leavePlan)})`) : ''));
  summary(score, thrown, initial);
  return false;
}

function summary(score: number, thrown: string[], initial: Route | null): void {
  if (!initial) return;
  console.log(dim(`  Thrown: ${thrown.join(' ')} · recommended from ${score}: ${formatRoute(initial)}`));
}

function usage(): void {
  console.log(`${bold('dft')} – darts finish trainer (phase 0 CLI)

  ${bold('explain')} <score>   recommended route, reasons, alternatives and miss tree
  ${bold('drill')}             practise finishes
      --mode quiz        type the route you'd take (default)
      --mode board       enter the darts you actually threw; re-plans after every dart
      --min/--max        range for random finishes (default 2–170)
      --score <n>        always the same finish
      --rounds <n>       default 10 · --hints shows the plan in board mode
      --with-bogeys      also ask for scores that can't be finished
  ${bold('table')}             recommended route for every score (--from, --to)
  ${bold('bogeys')}            max checkouts and scores without a finish

  Common options: --darts 1|2|3 (default 3) · --out double|master|straight · --fav 16,20 (favourite doubles)
  Examples: npm run dft -- explain 81
            npm run dft -- drill --min 41 --max 100 --mode board --hints`);
}

const cmd = positionals[0];
if (values.help || !cmd) usage();
else if (cmd === 'explain') await cmdExplain();
else if (cmd === 'drill') await cmdDrill();
else if (cmd === 'table') cmdTable();
else if (cmd === 'bogeys') cmdBogeys();
else fail(`Unknown command "${cmd}". Run with --help.`);
