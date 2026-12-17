/**
 * Transitions: what to score when you can't finish this visit (above 170, or on a bogey number),
 * so the next visit starts on a good finish.
 *
 * 1. Leave values: how good a remaining score is to come back to (from the checkout ranking).
 * 2. Setup DP: for each dart, the aim that maximises the expected leave value at the end of the
 *    visit, using the miss model (a hit, or the typical misses with their miss rates).
 *    Re-planning after every dart is built in: the DP is solved for every reachable state.
 */
import { ALL_TARGETS, label, scoreOf, type Segment } from '../board/segment';
import { applyDart } from '../rules/x01-rules';
import { canFinish, minDartsToFinish, type Route } from '../solver/enumerate';
import { MISS_RATE, missOutcomes } from './miss-model';
import { STANDARD_PROFILE } from './profile';
import { bestRoute, rankRoutes, type StrategyOptions } from './ranker';
import { checkoutSolver } from '../probability/checkout-dp';

const opts = (o: StrategyOptions) => ({ outRule: o.outRule ?? 'double', profile: o.profile ?? STANDARD_PROFILE });
const keyOf = (o: StrategyOptions) => `${opts(o).outRule}|${JSON.stringify(opts(o).profile)}|${o.throwModel?.id ?? ''}`;

// ─── Leave values ──────────────────────────────────────────────────────────────

const leaveCache = new Map<string, number>();

/**
 * How good `score` is to come back to with 3 darts: the best checkout route's total, scaled
 * to 0–1 by the profile's total weight. With a throw model: P(checking it out next visit).
 * 0 when there is no finish (bogey numbers, above 170).
 */
export function leaveValue(score: number, o: StrategyOptions = {}): number {
  const k = `${score}|${keyOf(o)}`;
  const hit = leaveCache.get(k);
  if (hit !== undefined) return hit;
  const { outRule, profile } = opts(o);
  let v = 0;
  if (o.throwModel) v = score >= 2 && score <= 170 ? checkoutSolver(o.throwModel, outRule).pFinish(score, 3) : 0;
  else if (score >= 2 && score <= 180 && canFinish(score, 3, outRule)) {
    const best = rankRoutes(score, 3, o)[0];
    const maxTotal = Object.values(profile.weights).reduce((a, w) => a + Math.max(0, w), 0);
    v = best && maxTotal > 0 ? Math.max(0, Math.min(1, best.total / maxTotal)) : 0;
  }
  if (leaveCache.size > 5000) leaveCache.clear();
  leaveCache.set(k, v);
  return v;
}

export type LeaveCategory = 'one-dart' | 'two-dart' | 'three-dart' | 'no-finish';

export interface LeaveInfo {
  readonly score: number;
  readonly value: number;
  readonly category: LeaveCategory;
  readonly route: Route | null;
}

const CATEGORY: Record<number, LeaveCategory> = { 1: 'one-dart', 2: 'two-dart', 3: 'three-dart' };

/** Leave values for every score 2–170. */
export function leaveTable(o: StrategyOptions = {}): LeaveInfo[] {
  const { outRule } = opts(o);
  return Array.from({ length: 169 }, (_, i) => {
    const score = i + 2;
    const m = minDartsToFinish(score, outRule);
    return { score, value: leaveValue(score, o), category: CATEGORY[m] ?? 'no-finish', route: bestRoute(score, 3, o) };
  });
}

export function describeLeave(score: number, o: StrategyOptions = {}): string {
  if (score === 0) return 'checked out';
  const r = canFinish(score, 3, opts(o).outRule) ? bestRoute(score, 3, o) : null;
  if (!r) return score > 170 ? 'no finish yet' : 'no finish (bogey number)';
  return `a ${r.length}-dart finish (${r.map(label).join(' ')})`;
}

// ─── Setup DP ──────────────────────────────────────────────────────────────────

/** Checking out during a setup visit beats any leave. */
export const FINISH_VALUE = 1.25;

/**
 * Value of ending the visit on `score` when it isn't a finish: tiny, but lower is better,
 * so the DP still prefers to get closer.
 */
const closeness = (score: number) => 0.04 * (1 - Math.min(Math.max(score - 2, 0), 499) / 499);

/** Largest leave value, so "get closer" stays a tiebreak at every skill level. */
const scaleCache = new Map<string, number>();
function leaveScale(o: StrategyOptions): number {
  if (!o.throwModel) return 1;
  const k = keyOf(o);
  const hit = scaleCache.get(k);
  if (hit !== undefined) return hit;
  const v = computeScale(o);
  if (scaleCache.size > 50) scaleCache.clear();
  scaleCache.set(k, v);
  return v;
}
function computeScale(o: StrategyOptions): number {
  let max = 0;
  for (let n = 2; n <= 170; n++) max = Math.max(max, leaveValue(n, o));
  return max || 1;
}

function terminal(score: number, o: StrategyOptions, scale: number): number {
  const v = leaveValue(score, o);
  return v > 0 ? v : closeness(score) * scale;
}

interface Outcome { segment: Segment; p: number }
const outcomeCache = new Map<Segment, Outcome[]>();
/** Where a dart aimed at `aim` lands: from the throw model, or the target / its typical misses (miss rates). */
export function dartOutcomes(aim: Segment, o: StrategyOptions = {}): readonly Outcome[] {
  if (o.throwModel) return o.throwModel.outcomes(aim);
  let out = outcomeCache.get(aim);
  if (!out) {
    const miss = MISS_RATE[aim.ring];
    out = [{ segment: aim, p: 1 - miss }, ...missOutcomes(aim).map((m) => ({ segment: m.segment, p: miss * m.weight }))];
    outcomeCache.set(aim, out);
  }
  return out;
}

/** Expected values closer than this are treated as equal when choosing an aim. */
export const NEAR_TIE = 0.01;

export interface AimValue { readonly aim: Segment; readonly value: number }

/** Solver for one visit starting on `start`. Memoised per state. */
/** Solvers are pure per (start, strategy), so drills replaying a session reuse them. Bounded. */
const solverCache = new Map<string, ReturnType<typeof buildVisitSolver>>();
function visitSolver(start: number, o: StrategyOptions) {
  const k = `${start}|${keyOf(o)}`;
  let solver = solverCache.get(k);
  if (!solver) {
    solver = buildVisitSolver(start, o);
    if (solverCache.size >= 200) solverCache.delete(solverCache.keys().next().value!);
    solverCache.set(k, solver);
  }
  return solver;
}

function buildVisitSolver(start: number, o: StrategyOptions) {
  const { outRule } = opts(o);
  const memo = new Map<number, AimValue[]>();
  const scale = leaveScale(o);
  const nearTie = NEAR_TIE * scale;
  const next = (r: number, seg: Segment, d: number): number => {
    const res = applyDart(r, seg, outRule);
    if (res.kind === 'finished') return FINISH_VALUE;
    if (res.kind === 'bust') return terminal(start, o, scale);
    return value(res.remaining, d - 1);
  };
  const ranked = (r: number, d: number): AimValue[] => {
    const k = r * 4 + d;
    let list = memo.get(k);
    if (!list) {
      list = ALL_TARGETS.map((aim) => ({ aim, value: dartOutcomes(aim, o).reduce((s, oc) => s + oc.p * next(r, oc.segment, d), 0) }))
        .sort((a, b) => b.value - a.value || scoreOf(b.aim) - scoreOf(a.aim));
      // Near-ties go to the conventional aim: the biggest-scoring target within a small band
      // (T20 over the bull from 117 when the difference is a fraction of a point).
      const top = list[0]!.value;
      const conventional = list.filter((a) => a.value >= top - nearTie).sort((a, b) => scoreOf(b.aim) - scoreOf(a.aim))[0]!;
      list = [conventional, ...list.filter((a) => a !== conventional)];
      memo.set(k, list);
    }
    return list;
  };
  const value = (r: number, d: number): number => (d <= 0 ? terminal(r, o, scale) : ranked(r, d)[0]!.value);
  /**
   * Expected value of a player's plan: they follow their aims while the darts hit; after a miss
   * they're off their plan and play the best aims from there (as a player would re-plan too).
   */
  const fixed = (r: number, aims: readonly Segment[], i: number): number => {
    if (i >= aims.length) return terminal(r, o, scale);
    const d = aims.length - i;
    return dartOutcomes(aims[i]!, o).reduce((s, oc) => {
      const res = applyDart(r, oc.segment, outRule);
      const onPlan = oc.segment === aims[i];
      const v = res.kind === 'finished' ? FINISH_VALUE
        : res.kind === 'bust' ? terminal(start, o, scale)
        : onPlan ? fixed(res.remaining, aims, i + 1) : value(res.remaining, d - 1);
      return s + oc.p * v;
    }, 0);
  };
  return { ranked, value, fixed, scale };
}

export interface SetupStep {
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly aim: Segment;
  readonly value: number;
  readonly runnerUp: AimValue | null;
  /** The runner-up is within NEAR_TIE (or even slightly higher): the aim was chosen as the conventional one. */
  readonly closeCall: boolean;
  /** Remaining after a hit (0 = checked out). */
  readonly ifHit: number;
  /** The most common miss and what it leaves. */
  readonly ifMiss: { readonly segment: Segment; readonly remaining: number; readonly bust: boolean } | null;
}

export interface SetupAdvice {
  readonly start: number;
  readonly dartsLeft: number;
  /** The plan if every dart hits (shorter if it checks out on the way). */
  readonly aims: readonly Segment[];
  readonly steps: readonly SetupStep[];
  /** What's left after the plan (0 if it checks out). */
  readonly leave: number;
  readonly leaveRoute: Route | null;
  readonly leaveValue: number;
  /** Expected leave value with re-planning after every dart (FINISH_VALUE for a checkout). */
  readonly expected: number;
  readonly reasons: readonly string[];
}

const pts = (v: number) => {
  const x = Math.min(v, 1) * 100;
  return x < 10 ? x.toFixed(1) : `${Math.round(x)}`;
};
/** "Expected leave quality 25 vs 23", or with a throw model "Chance to check out next visit 7.4% vs 6.9%". */
const quality = (o: StrategyOptions, a: number, b: number) =>
  o.throwModel ? `Chance to check out next visit ${pts(a)}% vs ${pts(b)}%.` : `Expected leave quality ${pts(a)} vs ${pts(b)}.`;

const adviceCache = new Map<string, SetupAdvice>();
export function adviseSetup(start: number, dartsLeft = 3, o: StrategyOptions = {}): SetupAdvice {
  const k = `${start}|${dartsLeft}|${keyOf(o)}`;
  let a = adviceCache.get(k);
  if (!a) {
    a = computeAdvice(start, dartsLeft, o);
    if (adviceCache.size >= 1000) adviceCache.delete(adviceCache.keys().next().value!);
    adviceCache.set(k, a);
  }
  return a;
}

function computeAdvice(start: number, dartsLeft: number, o: StrategyOptions): SetupAdvice {
  const { outRule } = opts(o);
  const solver = visitSolver(start, o);
  const steps: SetupStep[] = [];
  let r = start;
  for (let d = dartsLeft; d > 0; d--) {
    const list = solver.ranked(r, d);
    const best = list[0]!;
    const runnerUp = list.find((a) => a.aim !== best.aim && scoreOf(a.aim) !== scoreOf(best.aim)) ?? null;
    const hit = applyDart(r, best.aim, outRule);
    const mainMiss = missOutcomes(best.aim)[0];
    const missRes = mainMiss ? applyDart(r, mainMiss.segment, outRule) : null;
    steps.push({
      remaining: r, dartsLeft: d, aim: best.aim, value: best.value, runnerUp,
      closeCall: !!runnerUp && runnerUp.value > best.value - 0.002 * solver.scale,
      ifHit: hit.kind === 'continue' ? hit.remaining : hit.kind === 'finished' ? 0 : start,
      ifMiss: mainMiss && missRes
        ? { segment: mainMiss.segment, remaining: missRes.kind === 'continue' ? missRes.remaining : missRes.kind === 'finished' ? 0 : start, bust: missRes.kind === 'bust' }
        : null,
    });
    if (hit.kind !== 'continue') { r = hit.kind === 'finished' ? 0 : start; break; }
    r = hit.remaining;
  }
  const leave = r;
  const leaveRoute = leave > 0 && canFinish(leave, 3, outRule) ? bestRoute(leave, 3, o) : null;
  const aims = steps.map((s) => s.aim);
  const reasons: string[] = [];
  if (leave === 0) reasons.push(`${start} is a finish with ${dartsLeft} darts: go for it (${aims.map(label).join(' ')}).`);
  else reasons.push(`Score ${start - leave} (${aims.map(label).join(' ')}) to leave ${leave}: ${describeLeave(leave, o)}.`);
  // Explain the darts where the choice mattered most.
  const decisive = steps
    .filter((s) => s.runnerUp && s.value - s.runnerUp.value > 0.002 * solver.scale)
    .sort((a, b) => (b.value - b.runnerUp!.value) - (a.value - a.runnerUp!.value))
    .slice(0, 2)
    .sort((a, b) => b.dartsLeft - a.dartsLeft);
  for (const s of steps.filter((x) => x.closeCall).slice(0, 1)) {
    reasons.push(
      `On ${s.remaining}: ${label(s.aim)} and ${label(s.runnerUp!.aim)} are about as good ` +
        `(${o.throwModel ? `${pts(s.value)}% vs ${pts(s.runnerUp!.value)}% chance to check out next visit` : `${pts(s.value)} vs ${pts(s.runnerUp!.value)}`}); ` +
        `${label(s.aim)} is the standard aim.`,
    );
  }
  for (const s of decisive) {
    const ru = s.runnerUp!;
    const ruHit = applyDart(s.remaining, ru.aim, outRule);
    const ruLeave = ruHit.kind === 'continue' ? ruHit.remaining : ruHit.kind === 'finished' ? 0 : start;
    const miss = s.ifMiss
      ? s.ifMiss.bust ? ` and a miss into ${label(s.ifMiss.segment)} busts` : `, a miss into ${label(s.ifMiss.segment)} leaves ${s.ifMiss.remaining}`
      : '';
    reasons.push(
      `On ${s.remaining} with ${s.dartsLeft} dart${s.dartsLeft === 1 ? '' : 's'}: ${label(s.aim)} rather than ${label(ru.aim)}. ` +
        `A hit leaves ${s.ifHit}${s.dartsLeft === 1 ? ` (${describeLeave(s.ifHit, o)})` : ''}${miss}; ` +
        `${label(ru.aim)} would leave ${ruLeave}${s.dartsLeft === 1 ? ` (${describeLeave(ruLeave, o)})` : ''}. ` +
        quality(o, s.value, ru.value),
    );
  }
  return {
    start, dartsLeft, aims, steps, leave, leaveRoute,
    leaveValue: leave === 0 ? FINISH_VALUE : leaveValue(leave, o),
    expected: solver.value(start, dartsLeft),
    reasons,
  };
}

export interface SetupVerdict {
  /** False if the plan busts or ends on 1 when every dart hits. */
  readonly legal: boolean;
  readonly leave: number;
  readonly isRecommended: boolean;
  /** Expected leave value of throwing exactly these aims, and of the advice's aims. */
  readonly expected: number;
  readonly bestExpected: number;
  readonly advice: SetupAdvice;
  readonly reasons: readonly string[];
}

/** How good a player's own set-up plan is, compared with the advice. */
export function judgeSetup(aims: readonly Segment[], start: number, dartsLeft = 3, o: StrategyOptions = {}): SetupVerdict {
  const { outRule } = opts(o);
  const advice = adviseSetup(start, dartsLeft, o);
  const solver = visitSolver(start, o);
  let r = start;
  let legal = aims.length > 0 && aims.length <= dartsLeft;
  for (const a of aims) {
    const res = applyDart(r, a, outRule);
    if (res.kind === 'bust') { legal = false; break; }
    if (res.kind === 'finished') { r = 0; break; }
    r = res.remaining;
  }
  const leave = legal ? r : start;
  const expected = legal ? solver.fixed(start, aims, 0) : 0;
  const bestExpected = solver.fixed(start, advice.aims, 0);
  const same = aims.length === advice.aims.length && aims.every((a, i) => a === advice.aims[i]);
  const isRecommended = legal && (same || (leave === advice.leave && expected >= bestExpected - 0.005 * solver.scale) || expected >= bestExpected + 1e-9);
  const reasons: string[] = [];
  if (!legal) reasons.push(`If every dart hits, that plan busts from ${start}.`);
  else if (!isRecommended) {
    reasons.push(`Your plan leaves ${leave}: ${describeLeave(leave, o)}. ${advice.aims.map(label).join(' ')} leaves ${advice.leave}: ${describeLeave(advice.leave, o)}.`);
    reasons.push(`Counting typical misses: ${quality(o, expected, bestExpected)}`);
  }
  return { legal, leave, isRecommended, expected, bestExpected, advice, reasons };
}
