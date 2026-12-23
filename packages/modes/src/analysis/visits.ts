/**
 * Visit and dart breakdown (phase 23): how your scoring visits spread, and how your 1st, 2nd and 3rd darts of a visit
 * do. Each dart position is judged against what your scatter predicts for the targets those darts went at (observed −
 * expected), so a third dart that often goes at a double or the bull isn't called a fade.
 */
import { parseSegment, type ThrowModel } from '@dft/core';
import { thrownDarts } from '../calibration';
import { replay } from '../game-mode';
import { scoringTotals } from './your-visits';
import { scoring, type ScoringConfig, type ScoringEvent } from '../training/scoring';
import type { DatedSession } from '../progress/progress';

/** |z| at or above this is more than chance (two-sided 5%), as in the period comparison. */
export const VISIT_Z = 1.96;
/** Darts each position needs (dart 1 and dart 3) before the fade verdict. */
export const MIN_POSITION_DARTS = 30;

const BANDS: readonly [string, number, number][] = [
  ['Under 26', 0, 25], ['26–40', 26, 40], ['41–59', 41, 59], ['60–99', 60, 99], ['100–139', 100, 139], ['140–179', 140, 179], ['180', 180, 180],
];

export interface VisitBand { readonly label: string; readonly from: number; readonly to: number; readonly count: number; readonly share: number }

export interface DartPosition {
  /** 1, 2 or 3. */
  readonly position: number;
  readonly darts: number;
  readonly hits: number;
  /** Share of darts in the segment aimed at; null without darts. */
  readonly rate: number | null;
  /** What your scatter predicts for those same targets. */
  readonly expected: number | null;
}

export interface VisitSpread { readonly n: number; readonly bands: readonly VisitBand[]; readonly mean: number; readonly median: number; readonly sd: number }

export interface VisitBreakdown {
  /** Full scoring-trainer visits; null when there are none. */
  readonly visits: VisitSpread | null;
  /** X01 visits that start above 170 (phase 36); null when there are none. */
  readonly x01Visits: VisitSpread | null;
  /** Scoring trainer: average points of the 1st, 2nd and 3rd dart. */
  readonly pointsByDart: readonly (number | null)[];
  /** Every aimed dart in every mode, by its place in the visit. */
  readonly byDart: readonly DartPosition[];
  /** 3rd dart against the 1st, both against prediction: fades / improves when more than chance. */
  readonly fade: { readonly change: number | null; readonly z: number | null; readonly verdict: 'fades' | 'improves' | 'steady' | 'few' };
}

export interface VisitOptions {
  readonly model: ThrowModel;
  readonly dayOf: (ts: number) => string;
  readonly period?: { readonly from: string; readonly to: string } | null;
}

function spreadOf(totals: readonly number[]): VisitSpread | null {
  if (!totals.length) return null;
  const m = totals.reduce((a, b) => a + b, 0) / totals.length;
  const sorted = [...totals].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return {
    n: totals.length,
    bands: BANDS.map(([label, from, to]) => {
      const count = totals.filter((t) => t >= from && t <= to).length;
      return { label, from, to, count, share: count / totals.length };
    }),
    mean: m,
    median: sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2,
    sd: totals.length > 1 ? Math.sqrt(totals.reduce((a, t) => a + (t - m) ** 2, 0) / (totals.length - 1)) : 0,
  };
}

export function visitBreakdown(sessions: readonly DatedSession[], o: VisitOptions): VisitBreakdown {
  const these = o.period ? sessions.filter((s) => { const d = o.dayOf(s.createdAt); return d >= o.period!.from && d <= o.period!.to; }) : sessions;

  const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  // Points per dart: the scoring trainer only, where every dart goes at a scoring target.
  const points: number[][] = [[], [], []];
  for (const s of these) {
    if (s.modeId !== scoring.id) continue;
    for (const v of replay(scoring, s.config as ScoringConfig, s.events as ScoringEvent[]).visits) {
      if (v.darts.length === 3) v.darts.forEach((d, i) => points[i]!.push(d.points));
    }
  }

  // Every aimed dart, by place in the visit, against prediction.
  const pos = [0, 1, 2].map(() => ({ darts: 0, hits: 0, e: 0, v: 0 }));
  for (const s of these) {
    for (const d of thrownDarts(s)) {
      if (d.dartInVisit > 2 || !d.aim) continue;
      const aim = parseSegment(d.aim);
      if (!aim || aim.ring === 'MISS') continue;
      const p = Math.min(0.999, Math.max(0.001, o.model.p(aim, aim)));
      const t = pos[d.dartInVisit]!;
      t.darts++; t.e += p; t.v += p * (1 - p);
      if (parseSegment(d.hit) === aim) t.hits++;
    }
  }
  const byDart: DartPosition[] = pos.map((t, i) => ({
    position: i + 1, darts: t.darts, hits: t.hits,
    rate: t.darts ? t.hits / t.darts : null, expected: t.darts ? t.e / t.darts : null,
  }));
  const [a, , c] = pos as [typeof pos[0], typeof pos[0], typeof pos[0]];
  let change: number | null = null, z: number | null = null;
  if (a.darts && c.darts) {
    change = (c.hits - c.e) / c.darts - (a.hits - a.e) / a.darts;
    const se = Math.sqrt(a.v / a.darts ** 2 + c.v / c.darts ** 2);
    z = se > 0 ? change / se : 0;
  }
  const enough = a.darts >= MIN_POSITION_DARTS && c.darts >= MIN_POSITION_DARTS;
  const verdict = !enough || z === null ? 'few' : z <= -VISIT_Z ? 'fades' : z >= VISIT_Z ? 'improves' : 'steady';

  return {
    visits: spreadOf(scoringTotals(these, 'scoring')),
    x01Visits: spreadOf(scoringTotals(these, 'x01')),
    pointsByDart: points.map((p) => (p.length ? mean(p) : null)),
    byDart,
    fade: { change, z, verdict },
  };
}
