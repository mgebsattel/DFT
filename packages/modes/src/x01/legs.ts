/**
 * Your X01 legs (phase 28): one record per leg you threw in, for two questions.
 * - First 9: do you start legs strongly or need time to settle? The first-9 average is compared leg by leg with your
 *   later *scoring* darts (visits that start above 170), not with the full-leg average: that one includes the darts
 *   at a finish and would make everyone look like a strong starter.
 * - Darts at the double: how many darts a leg you win takes once you stand on a one-dart finish (double out only),
 *   and whether that number comes down over time.
 */
import { minDartsToFinish } from '@dft/core';
import { replay } from '../game-mode';
import { weekStart, type DatedSession } from '../progress/progress';
import { dartsIn, visitPoints, x01, type Visit, type X01Config, type X01Event } from './x01';

/** |z| at or above this is more than chance (two-sided 5%), as in phases 21–24. */
export const LEG_Z = 1.96;
/** Legs a verdict needs (first 9: legs with both parts; darts at the double: per half). */
export const LEG_MIN_LEGS = 10;
/** Darts a leg needs before its first 9 count in the comparison. */
const FIRST = 9;
/** Above this a visit can't end on a one-dart finish, so all its darts are scoring darts. */
const SCORING_ABOVE = 170;

export interface LegRecord {
  readonly session: string;
  readonly leg: number;
  readonly day: string;
  readonly start: number;
  readonly darts: number;
  readonly points: number;
  /** The first 9 darts (fewer in a short leg). */
  readonly first9: { readonly darts: number; readonly points: number };
  /** Darts after the 9th in visits that start above 170. */
  readonly later: { readonly darts: number; readonly points: number };
  readonly won: boolean;
  readonly doubleOut: boolean;
  /** Darts thrown on a one-dart finish; null when not double out or a visit that could reach one was a total. */
  readonly atDouble: number | null;
}

/** Your legs, oldest first: the session's seat is "you" (else the first player). */
export function x01Legs(sessions: readonly DatedSession[], dayOf: (ts: number) => string): LegRecord[] {
  const out: LegRecord[] = [];
  const sorted = sessions.filter((s) => s.modeId === x01.id).sort((a, b) => a.createdAt - b.createdAt);
  for (const s of sorted) {
    const cfg = s.config as X01Config;
    const state = replay(x01, cfg, s.events as X01Event[]);
    const me = s.seat ?? 0;
    const byLeg = new Map<number, Visit[]>();
    for (const v of state.visits) {
      if (v.player !== me) continue;
      const list = byLeg.get(v.leg);
      if (list) list.push(v);
      else byLeg.set(v.leg, [v]);
    }
    for (const [legIndex, visits] of byLeg) {
      let darts = 0, points = 0, f9d = 0, f9p = 0, ld = 0, lp = 0, atDouble = 0, unknown = false;
      for (const v of visits) {
        const n = dartsIn(v);
        const take = Math.max(0, Math.min(n, FIRST - darts));
        f9d += take;
        f9p += visitPoints(v, 0, take);
        if (v.start > SCORING_ABOVE && take < n) {
          ld += n - take;
          lp += visitPoints(v, take, n);
        }
        if (v.totalDarts !== undefined) {
          if (v.start <= SCORING_ABOVE) unknown = true;
        } else {
          for (const r of v.before) if (r >= 2 && r <= 50 && minDartsToFinish(r, 'double') === 1) atDouble++;
        }
        darts += n;
        points += v.scored;
      }
      out.push({
        session: s.id, leg: legIndex, day: dayOf(s.createdAt), start: cfg.startScore, darts, points,
        first9: { darts: f9d, points: f9p }, later: { darts: ld, points: lp },
        won: visits.at(-1)!.result === 'checkout',
        doubleOut: cfg.outRule === 'double',
        atDouble: cfg.outRule !== 'double' || unknown ? null : atDouble,
      });
    }
  }
  return out;
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: readonly number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) : 0;
};
/** z of a difference with its standard error; no spread at all means any difference is clear. */
const zOf = (diff: number, se: number) => (se > 0 ? diff / se : diff === 0 ? 0 : Math.sign(diff) * Infinity);

export interface First9Report {
  /** First-9 average (points per 3 darts) over every leg. */
  readonly average: number | null;
  /** Your three-dart average over every dart of those legs. */
  readonly fullAverage: number | null;
  /** Average of your later scoring darts (after the 9th, visits above 170), per compared leg, then averaged. */
  readonly later: number | null;
  /** Three-dart averages per compared leg, averaged over those legs: first 9, later scoring darts, every dart. */
  readonly compared: { readonly first9: number; readonly later: number; readonly whole: number } | null;
  /** Legs with a full first 9 and later scoring darts: the ones compared. */
  readonly legs: number;
  /** Mean of first 9 − later, per leg (points per 3 darts). */
  readonly diff: number | null;
  readonly z: number | null;
  readonly verdict: 'strong-start' | 'slow-start' | 'steady' | 'few';
}

export interface DoublesBucket { readonly label: string; readonly legs: number; readonly share: number }

export interface DoublesWeek { readonly week: string; readonly legs: number; readonly perLeg: number | null }

export interface LegDoublesReport {
  /** Legs won with every dart at a finish known (double out). */
  readonly won: number;
  /** Legs won but left out: a visit that could reach a double was entered as a total. */
  readonly excluded: number;
  /** Darts at the double per leg won. */
  readonly perLeg: number | null;
  readonly spread: readonly DoublesBucket[];
  /** Legs where you stood on a double but didn't check out (lost, or not finished), and the darts thrown there. */
  readonly notWon: { readonly legs: number; readonly darts: number };
  /** Per week (Monday) with legs won, oldest first. */
  readonly weeks: readonly DoublesWeek[];
  /** Your earlier half of legs won against the recent half: fewer darts is better. */
  readonly change: { readonly earlier: number | null; readonly recent: number | null; readonly z: number | null; readonly verdict: 'better' | 'worse' | 'steady' | 'few' };
}

export interface LegReport {
  readonly legs: number;
  readonly first9: First9Report;
  readonly doubles: LegDoublesReport;
}

const BUCKETS: readonly [string, number, number][] = [['1', 1, 1], ['2', 2, 2], ['3', 3, 3], ['4–6', 4, 6], ['7+', 7, Infinity]];

export function legReport(sessions: readonly DatedSession[], o: { readonly dayOf: (ts: number) => string }): LegReport {
  const legs = x01Legs(sessions, o.dayOf);

  // First 9.
  let f9d = 0, f9p = 0, darts = 0, points = 0;
  // Per compared leg: first 9, later scoring darts and whole leg, each as a three-dart average. Means over legs, so
  // the table's first 9 − later is exactly the mean difference the verdict is about.
  const f9s: number[] = [], laters: number[] = [], wholes: number[] = [], diffs: number[] = [];
  for (const l of legs) {
    f9d += l.first9.darts; f9p += l.first9.points;
    darts += l.darts; points += l.points;
    if (l.first9.darts === FIRST && l.later.darts >= 3) {
      const f = (l.first9.points / FIRST) * 3, later = (l.later.points / l.later.darts) * 3;
      f9s.push(f); laters.push(later); wholes.push((l.points / l.darts) * 3); diffs.push(f - later);
    }
  }
  const diff = diffs.length ? mean(diffs) : null;
  const fz = diffs.length > 1 ? zOf(diff!, Math.sqrt(variance(diffs) / diffs.length)) : null;
  const first9: First9Report = {
    average: f9d ? (f9p / f9d) * 3 : null,
    fullAverage: darts ? (points / darts) * 3 : null,
    later: diffs.length ? mean(laters) : null,
    compared: diffs.length ? { first9: mean(f9s), later: mean(laters), whole: mean(wholes) } : null,
    legs: diffs.length,
    diff,
    z: fz,
    verdict: diffs.length < LEG_MIN_LEGS ? 'few' : fz! >= LEG_Z ? 'strong-start' : fz! <= -LEG_Z ? 'slow-start' : 'steady',
  };

  // Darts at the double.
  const won = legs.filter((l) => l.won && l.atDouble !== null);
  const counts = won.map((l) => l.atDouble!);
  const notWon = legs.filter((l) => !l.won && l.atDouble !== null && l.atDouble > 0);
  const byWeek = new Map<string, number[]>();
  for (const l of won) {
    const w = weekStart(l.day);
    const list = byWeek.get(w);
    if (list) list.push(l.atDouble!);
    else byWeek.set(w, [l.atDouble!]);
  }
  const half = Math.floor(counts.length / 2);
  const earlier = counts.slice(0, half), recent = counts.slice(counts.length - half);
  let change: LegDoublesReport['change'] = { earlier: null, recent: null, z: null, verdict: 'few' };
  if (half >= LEG_MIN_LEGS) {
    const d = mean(recent) - mean(earlier);
    const z = zOf(d, Math.sqrt(variance(earlier) / half + variance(recent) / half));
    change = { earlier: mean(earlier), recent: mean(recent), z, verdict: z <= -LEG_Z ? 'better' : z >= LEG_Z ? 'worse' : 'steady' };
  }
  const doubles: LegDoublesReport = {
    won: won.length,
    excluded: legs.filter((l) => l.won && l.doubleOut && l.atDouble === null).length,
    perLeg: counts.length ? mean(counts) : null,
    spread: BUCKETS.map(([label, from, to]) => {
      const k = counts.filter((c) => c >= from && c <= to).length;
      return { label, legs: k, share: counts.length ? k / counts.length : 0 };
    }),
    notWon: { legs: notWon.length, darts: notWon.reduce((a, l) => a + l.atDouble!, 0) },
    weeks: [...byWeek.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([week, xs]) => ({ week, legs: xs.length, perLeg: mean(xs) })),
    change,
  };
  return { legs: legs.length, first9, doubles };
}
