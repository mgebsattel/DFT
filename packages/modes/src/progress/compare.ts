/**
 * Compare two periods (phase 21): scoring average, doubles, one-visit checkouts and scatter, each with the change and
 * whether it is more than chance.
 *
 * Doubles and checkouts are judged by how far you are above or below what your scatter predicts for the darts and
 * finishes you actually played (observed − expected, per dart or visit), so playing easier finishes or doubles in one
 * period doesn't look like progress. Scoring compares visit totals (Welch's t); scatter compares σ² (log-variance test).
 */
import type { ThrowModel } from '@dft/core';
import { calibrateSkill, MIN_POSITIONED_DARTS } from '../calibration';
import { doublesReport } from '../analysis/doubles';
import { finishMap } from '../analysis/finishes';
import { replay } from '../game-mode';
import { scoring, type ScoringConfig, type ScoringEvent } from '../training/scoring';
import { MIN_TREND_DARTS } from './trends';
import type { DatedSession } from './progress';

/** |z| at or above this is "more than chance" (two-sided 5%), the same for every measure. */
export const COMPARE_Z = 1.96;
/** Data each period needs before a measure is judged. */
export const COMPARE_MIN = Object.freeze({ scoringVisits: 10, doubleDarts: MIN_TREND_DARTS, checkoutVisits: 10, scatterDarts: MIN_POSITIONED_DARTS });

/** A period of whole days, both ends included (YYYY-MM-DD). */
export interface Period { readonly from: string; readonly to: string }

export type CompareKey = 'scoring' | 'doubles' | 'checkout' | 'scatter';
/** better / worse: more than chance; same: could be chance; few: not enough data in a period. */
export type CompareVerdict = 'better' | 'worse' | 'same' | 'few';

export interface CompareSide {
  /** Scoring: three-dart average · doubles, checkout: hit / checkout rate · scatter: σ in mm. Null without data. */
  readonly value: number | null;
  /** Visits (scoring, checkout), darts (doubles), positioned darts (scatter). */
  readonly n: number;
  /** Doubles, checkout: the rate your scatter predicts for what you played. */
  readonly expected?: number | null;
}

export interface MetricComparison {
  readonly key: CompareKey;
  readonly before: CompareSide;
  readonly after: CompareSide;
  /** after − before; null when a side has no data. */
  readonly change: number | null;
  /** Doubles, checkout: change in (rate − expected), what the verdict is based on. */
  readonly adjustedChange?: number | null;
  /** Positive = better, whatever the measure's direction. */
  readonly z: number | null;
  readonly verdict: CompareVerdict;
}

export interface CompareOptions {
  readonly before: Period;
  readonly after: Period;
  readonly dayOf: (ts: number) => string;
  /** The plain scatter model (no doubles ratios), as for every measurement. */
  readonly model: ThrowModel;
}

const inPeriod = (p: Period, dayOf: (ts: number) => string) => (s: DatedSession) => {
  const d = dayOf(s.createdAt);
  return d >= p.from && d <= p.to;
};

const verdictOf = (z: number | null, enough: boolean): CompareVerdict =>
  !enough || z === null ? 'few' : z >= COMPARE_Z ? 'better' : z <= -COMPARE_Z ? 'worse' : 'same';

/** Full scoring visits' totals. */
function visitTotals(sessions: readonly DatedSession[]): number[] {
  const out: number[] = [];
  for (const s of sessions) {
    if (s.modeId !== scoring.id) continue;
    for (const v of replay(scoring, s.config as ScoringConfig, s.events as ScoringEvent[]).visits) if (v.darts.length === 3) out.push(v.total);
  }
  return out;
}

function meanVar(x: readonly number[]): { mean: number; v: number } {
  const mean = x.reduce((a, b) => a + b, 0) / x.length;
  const v = x.length > 1 ? x.reduce((a, b) => a + (b - mean) ** 2, 0) / (x.length - 1) : 0;
  return { mean, v };
}

function compareScoring(a: readonly DatedSession[], b: readonly DatedSession[]): MetricComparison {
  const ta = visitTotals(a), tb = visitTotals(b);
  const side = (t: number[]): CompareSide => ({ value: t.length ? meanVar(t).mean : null, n: t.length });
  const before = side(ta), after = side(tb);
  let z: number | null = null;
  if (ta.length > 1 && tb.length > 1) {
    const x = meanVar(ta), y = meanVar(tb);
    const se = Math.sqrt(x.v / ta.length + y.v / tb.length);
    z = se > 0 ? (y.mean - x.mean) / se : y.mean === x.mean ? 0 : Math.sign(y.mean - x.mean) * Infinity;
  }
  const enough = ta.length >= COMPARE_MIN.scoringVisits && tb.length >= COMPARE_MIN.scoringVisits;
  return { key: 'scoring', before, after, change: before.value !== null && after.value !== null ? after.value - before.value : null, z, verdict: verdictOf(z, enough) };
}

/** Observed against expected: n trials, o successes, e expected successes, v = Σ p(1 − p). */
interface Tally { n: number; o: number; e: number; v: number }

function compareRates(key: 'doubles' | 'checkout', a: Tally, b: Tally, min: number): MetricComparison {
  const side = (t: Tally): CompareSide => ({ value: t.n ? t.o / t.n : null, n: t.n, expected: t.n ? t.e / t.n : null });
  const resid = (t: Tally) => (t.o - t.e) / t.n;
  const before = side(a), after = side(b);
  let z: number | null = null;
  let adjustedChange: number | null = null;
  if (a.n && b.n) {
    adjustedChange = resid(b) - resid(a);
    const se = Math.sqrt(a.v / a.n ** 2 + b.v / b.n ** 2);
    z = se > 0 ? adjustedChange / se : 0;
  }
  return {
    key, before, after, change: before.value !== null && after.value !== null ? after.value - before.value : null,
    adjustedChange, z, verdict: verdictOf(z, a.n >= min && b.n >= min),
  };
}

function doublesTally(sessions: readonly DatedSession[], model: ThrowModel): Tally {
  const t: Tally = { n: 0, o: 0, e: 0, v: 0 };
  for (const r of doublesReport(sessions, model).doubles) {
    t.n += r.darts; t.o += r.hits; t.e += r.darts * r.expected; t.v += r.darts * r.expected * (1 - r.expected);
  }
  return t;
}

function checkoutTally(sessions: readonly DatedSession[], model: ThrowModel): Tally {
  const t: Tally = { n: 0, o: 0, e: 0, v: 0 };
  for (const c of finishMap(sessions, model)) {
    if (!c.finishable || !c.board.visits) continue;
    const p = c.expected ?? 0;
    t.n += c.board.visits; t.o += c.board.checkouts; t.e += c.board.visits * p; t.v += c.board.visits * p * (1 - p);
  }
  return t;
}

function compareScatter(a: readonly DatedSession[], b: readonly DatedSession[]): MetricComparison {
  const fit = (s: readonly DatedSession[]) => {
    const c = calibrateSkill(s);
    return c.source === 'positions' ? { sigma: c.sigma, n: c.positioned } : { sigma: null, n: c.positioned };
  };
  const x = fit(a), y = fit(b);
  const before: CompareSide = { value: x.sigma, n: x.n }, after: CompareSide = { value: y.sigma, n: y.n };
  let z: number | null = null;
  if (x.sigma && y.sigma) {
    // ln(σ²) has variance ≈ 2/df; two axes give df ≈ 2n − 2. Smaller scatter is better, so the sign is flipped.
    const se = Math.sqrt(2 / (2 * x.n - 2) + 2 / (2 * y.n - 2));
    z = -Math.log((y.sigma * y.sigma) / (x.sigma * x.sigma)) / se;
  }
  const enough = x.n >= COMPARE_MIN.scatterDarts && y.n >= COMPARE_MIN.scatterDarts && x.sigma !== null && y.sigma !== null;
  return { key: 'scatter', before, after, change: x.sigma !== null && y.sigma !== null ? y.sigma - x.sigma : null, z, verdict: verdictOf(z, enough) };
}

/** Scoring, doubles, checkouts and scatter in `before` against `after`. Simulated sessions never count (see phase 20). */
export function comparePeriods(sessions: readonly DatedSession[], o: CompareOptions): MetricComparison[] {
  const a = sessions.filter(inPeriod(o.before, o.dayOf));
  const b = sessions.filter(inPeriod(o.after, o.dayOf));
  return [
    compareScoring(a, b),
    compareRates('doubles', doublesTally(a, o.model), doublesTally(b, o.model), COMPARE_MIN.doubleDarts),
    compareRates('checkout', checkoutTally(a, o.model), checkoutTally(b, o.model), COMPARE_MIN.checkoutVisits),
    compareScatter(a, b),
  ];
}
