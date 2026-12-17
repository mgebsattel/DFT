/**
 * Your doubles (phase 11): every dart aimed at a double or the bull, from every mode, against what a player
 * with your scatter hits, where the misses go, and which doubles are safest for you. Bob's 27 rounds entered as
 * a hit count count too (3 darts at the round's double). Insights take their doubles from here.
 */
import { neighbours, parseSegment, type Segment, type ThrowModel } from '@dft/core';
import { effectiveEvents } from '../game-mode';
import { thrownDarts, type StoredSession } from '../calibration';
import { bobs27, bobsAim, type Bobs27Config, type Bobs27Event } from '../training/bobs-27';

/** Darts at a double before it is judged (safest / weakest, better / worse than expected). */
export const MIN_DOUBLE_DARTS = 15;
/** How strongly a double's rate is pulled toward the expected rate while there are few darts (in darts). */
const PRIOR_DARTS = 10;
const Z = 1.5;

export type DoubleVerdict = 'better' | 'worse' | 'as expected' | 'few darts';

export interface DoubleRow {
  /** "D1" … "D20" or "Bull". */
  readonly double: string;
  readonly darts: number;
  readonly hits: number;
  readonly rate: number;
  /** What a player with your scatter hits. */
  readonly expected: number;
  /** Misses into the same number (the single, or the 25 for the bull). */
  readonly inside: number;
  /** Misses off the board. */
  readonly outside: number;
  /** Misses into a neighbouring number. */
  readonly beside: number;
  /** Other misses, and misses of rounds entered as a hit count (where they went is unknown). */
  readonly other: number;
  /** The rate pulled toward the expected one while there are few darts: what ranks safest / weakest. */
  readonly smoothed: number;
  readonly z: number;
  readonly verdict: DoubleVerdict;
}

export interface DoublesReport {
  readonly doubles: readonly DoubleRow[];
  readonly darts: number;
  readonly hits: number;
  readonly rate: number | null;
  /** Doubles with enough darts, best first (only those you hit at least as often as expected) / weakest first (none better than expected). */
  readonly safest: readonly string[];
  readonly weakest: readonly string[];
}

const isDouble = (s: Segment) => s.ring === 'D' || s.ring === 'DB';
const nameOf = (s: Segment) => (s.ring === 'DB' ? 'Bull' : `D${s.number}`);

type Tally = { darts: number; hits: number; inside: number; outside: number; beside: number; other: number; aim: Segment };

export function doublesReport(sessions: readonly StoredSession[], model: ThrowModel): DoublesReport {
  const t = new Map<string, Tally>();
  const tally = (aim: Segment) => {
    const k = nameOf(aim);
    let x = t.get(k);
    if (!x) t.set(k, (x = { darts: 0, hits: 0, inside: 0, outside: 0, beside: 0, other: 0, aim }));
    return x;
  };
  const dart = (aim: Segment, hit: Segment) => {
    const x = tally(aim);
    x.darts++;
    if (hit === aim) x.hits++;
    else if (hit.ring === 'MISS') x.outside++;
    else if (aim.ring === 'DB') { if (hit.ring === 'SB') x.inside++; else x.other++; }
    else if (hit.number === aim.number) x.inside++;
    else if (hit.number !== null && neighbours(aim.number!).includes(hit.number)) x.beside++;
    else x.other++;
  };
  for (const s of sessions) {
    for (const d of thrownDarts(s)) {
      const aim = d.aim ? parseSegment(d.aim) : null;
      const hit = parseSegment(d.hit);
      if (aim && hit && isDouble(aim)) dart(aim, hit);
    }
    if (s.modeId === bobs27.id) {
      // Rounds entered as a hit count: 3 darts at the round's double, where the misses went is unknown.
      let state = bobs27.init(s.config as Bobs27Config);
      for (const e of effectiveEvents(s.events as Bobs27Event[])) {
        if (e.type === 'round' && state.target !== null && state.pending.length === 0) {
          const aim = parseSegment(bobsAim(state.target));
          if (aim) {
            const x = tally(aim);
            const hits = Math.max(0, Math.min(3, e.hits));
            x.darts += 3; x.hits += hits; x.other += 3 - hits;
          }
        }
        state = bobs27.apply(state, e);
      }
    }
  }
  const rows: DoubleRow[] = [...t.entries()].map(([double, x]) => {
    const p = Math.min(0.999, Math.max(0.001, model.p(x.aim, x.aim)));
    const z = (x.hits - x.darts * p) / Math.sqrt(x.darts * p * (1 - p));
    const verdict: DoubleVerdict = x.darts < MIN_DOUBLE_DARTS ? 'few darts' : z >= Z ? 'better' : z <= -Z ? 'worse' : 'as expected';
    return {
      double, darts: x.darts, hits: x.hits, rate: x.hits / x.darts, expected: p,
      inside: x.inside, outside: x.outside, beside: x.beside, other: x.other,
      smoothed: (x.hits + PRIOR_DARTS * p) / (x.darts + PRIOR_DARTS), z, verdict,
    };
  }).sort((a, b) => b.darts - a.darts || a.double.localeCompare(b.double, 'en', { numeric: true }));
  const judged = rows.filter((r) => r.darts >= MIN_DOUBLE_DARTS);
  const darts = rows.reduce((n, r) => n + r.darts, 0);
  const hits = rows.reduce((n, r) => n + r.hits, 0);
  return {
    doubles: rows, darts, hits, rate: darts ? hits / darts : null,
    safest: judged.filter((r) => r.rate >= r.expected).sort((a, b) => b.smoothed - a.smoothed).map((r) => r.double),
    weakest: judged.filter((r) => r.verdict !== 'better').sort((a, b) => a.smoothed - b.smoothed).map((r) => r.double),
  };
}

// ── Ratios for route advice (phase 15) ─────────────────────────────────────

/** Prior for advice, in darts: much heavier than the report's, so a few unlucky darts don't flip routes. */
export const RATIO_PRIOR_DARTS = 30;
/** Ratios stay within this range, rounded to 0.05. */
export const RATIO_MIN = 0.6;
export const RATIO_MAX = 1.6;

/**
 * Your doubles as ratios to what your scatter predicts, for the strategy (1–20, 25 = bull): only doubles with
 * `MIN_DOUBLE_DARTS` darts; pulled toward 1 with `RATIO_PRIOR_DARTS`; clamped and rounded; ratios of 1 left out.
 * Build the report with the plain scatter model: measured against itself, every double would read 1.
 */
export function doubleRatios(report: DoublesReport): Record<number, number> {
  const out: Record<number, number> = {};
  for (const r of report.doubles) {
    if (r.darts < MIN_DOUBLE_DARTS) continue;
    const smoothed = (r.hits + RATIO_PRIOR_DARTS * r.expected) / (r.darts + RATIO_PRIOR_DARTS);
    const ratio = Math.round(Math.max(RATIO_MIN, Math.min(RATIO_MAX, smoothed / r.expected)) * 20) / 20;
    if (ratio !== 1) out[r.double === 'Bull' ? 25 : Number(r.double.slice(1))] = ratio;
  }
  return out;
}
