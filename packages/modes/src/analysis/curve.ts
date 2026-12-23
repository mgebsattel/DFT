/**
 * Session curve (phase 24): your hit rate by how far into a practice you are, against what your scatter predicts for
 * the targets (observed − expected, as in phases 21 and 23), so warm-up darts at easy targets or late darts at doubles
 * don't skew it. Sessions on the same day less than SITTING_GAP_MIN apart are one sitting: warming up with Around the
 * Clock and then drilling checkouts is one practice.
 */
import { parseSegment, type ThrowModel } from '@dft/core';
import { thrownDarts } from '../calibration';
import type { DatedSession } from '../progress/progress';

/** |z| at or above this is more than chance (two-sided 5%). */
export const CURVE_Z = 1.96;
/** Aimed darts a stretch needs before it is judged. */
export const CURVE_MIN_DARTS = 30;
/** Minutes between sessions that still count as one sitting. */
export const SITTING_GAP_MIN = 30;

const BUCKETS: readonly [string, number, number | null][] = [
  ['1–9', 1, 9], ['10–30', 10, 30], ['31–60', 31, 60], ['61–100', 61, 100], ['101–150', 101, 150], ['151+', 151, null],
];

export interface CurveBucket {
  readonly label: string;
  readonly from: number;
  /** Last dart of the stretch; null = open-ended. */
  readonly to: number | null;
  /** Aimed darts in this stretch, over all sittings. */
  readonly darts: number;
  readonly hits: number;
  readonly rate: number | null;
  /** What your scatter hits at the same targets. */
  readonly expected: number | null;
  /** rate − expected. */
  readonly residual: number | null;
  /** Sittings that reached this stretch. */
  readonly sittings: number;
}

export interface SessionCurve {
  /** Sittings with darts in them. */
  readonly sittings: number;
  readonly buckets: readonly CurveBucket[];
  /** Darts 10–30 against darts 1–9: do your first darts need a warm-up? */
  readonly warmup: { readonly gain: number | null; readonly z: number | null; readonly verdict: 'warms-up' | 'ready' | 'few' };
  /** The first stretch clearly below your best stretch before it, if any. */
  readonly tiredness: {
    readonly verdict: 'tires' | 'holds' | 'few';
    /** First dart of the stretch where you drop. */
    readonly dropFrom: number | null;
    /** How far below the best earlier stretch (rate against prediction). */
    readonly drop: number | null;
    readonly z: number | null;
    /** Holds: judged up to this dart. */
    readonly upTo: number | null;
  };
  /** Darts before the drop: a session length to aim for, or null when you don't drop. */
  readonly suggestedDarts: number | null;
  /** Median seconds per dart in sittings of 18 darts or more (breaks inside a sitting included). */
  readonly secondsPerDart: number | null;
}

export interface CurveOptions {
  readonly model: ThrowModel;
  readonly dayOf: (ts: number) => string;
  readonly period?: { readonly from: string; readonly to: string } | null;
}

export function sessionCurve(sessions: readonly DatedSession[], o: CurveOptions): SessionCurve {
  const these = (o.period ? sessions.filter((s) => { const d = o.dayOf(s.createdAt); return d >= o.period!.from && d <= o.period!.to; }) : sessions)
    .map((s) => ({ s, darts: thrownDarts(s) }))
    .filter((x) => x.darts.length > 0)
    .sort((a, b) => a.s.createdAt - b.s.createdAt);

  // Sittings: same day, less than SITTING_GAP_MIN after the previous session ended.
  const sittings: { start: number; end: number; darts: (typeof these)[number]['darts'][number][] }[] = [];
  for (const { s, darts } of these) {
    const last = sittings[sittings.length - 1];
    const end = Math.max(s.updatedAt ?? s.createdAt, s.createdAt);
    if (last && o.dayOf(last.end) === o.dayOf(s.createdAt) && s.createdAt - last.end < SITTING_GAP_MIN * 60_000) {
      last.darts.push(...darts);
      last.end = Math.max(last.end, end);
    } else {
      sittings.push({ start: s.createdAt, end, darts: [...darts] });
    }
  }

  const acc = BUCKETS.map(() => ({ darts: 0, hits: 0, e: 0, v: 0, sittings: 0 }));
  let longest = 0;
  for (const st of sittings) {
    longest = Math.max(longest, st.darts.length);
    const reached = new Set<number>();
    st.darts.forEach((d, i) => {
      const n = i + 1;
      const b = BUCKETS.findIndex(([, from, to]) => n >= from && (to === null || n <= to));
      reached.add(b);
      if (!d.aim) return;
      const aim = parseSegment(d.aim);
      if (!aim || aim.ring === 'MISS') return;
      const p = Math.min(0.999, Math.max(0.001, o.model.p(aim, aim)));
      const t = acc[b]!;
      t.darts++; t.e += p; t.v += p * (1 - p);
      if (parseSegment(d.hit) === aim) t.hits++;
    });
    for (const b of reached) acc[b]!.sittings++;
  }
  const buckets: CurveBucket[] = BUCKETS.map(([label, from, to], i) => {
    const t = acc[i]!;
    const rate = t.darts ? t.hits / t.darts : null;
    const expected = t.darts ? t.e / t.darts : null;
    return { label, from, to, darts: t.darts, hits: t.hits, rate, expected, residual: rate === null ? null : rate - expected!, sittings: t.sittings };
  });
  const judged = (i: number) => acc[i]!.darts >= CURVE_MIN_DARTS;
  const res = (i: number) => buckets[i]!.residual!;
  const variance = (i: number) => acc[i]!.v / acc[i]!.darts ** 2;
  const zOf = (a: number, b: number) => { const se = Math.sqrt(variance(a) + variance(b)); return se > 0 ? (res(b) - res(a)) / se : 0; };

  // Warm-up: darts 10–30 against 1–9.
  let warmup: SessionCurve['warmup'] = { gain: null, z: null, verdict: 'few' };
  if (acc[0]!.darts && acc[1]!.darts) {
    const gain = res(1) - res(0);
    const z = zOf(0, 1);
    warmup = { gain, z, verdict: judged(0) && judged(1) ? (z >= CURVE_Z ? 'warms-up' : 'ready') : 'few' };
  }

  // Tiredness: the first judged stretch clearly below the best judged stretch before it.
  const idx = buckets.map((_, i) => i).filter(judged);
  let tiredness: SessionCurve['tiredness'] = { verdict: 'few', dropFrom: null, drop: null, z: null, upTo: null };
  if (idx.length >= 2) {
    let best = idx[0]!;
    let found: { at: number; z: number; drop: number } | null = null;
    for (const i of idx.slice(1)) {
      const z = zOf(best, i);
      if (z <= -CURVE_Z) { found = { at: i, z, drop: res(best) - res(i) }; break; }
      if (res(i) > res(best)) best = i;
    }
    const lastJudged = idx[idx.length - 1]!;
    tiredness = found
      ? { verdict: 'tires', dropFrom: buckets[found.at]!.from, drop: found.drop, z: found.z, upTo: null }
      : { verdict: 'holds', dropFrom: null, drop: null, z: null, upTo: Math.min(buckets[lastJudged]!.to ?? longest, longest) };
  }

  const paces = sittings
    .filter((st) => st.darts.length >= 18 && st.end > st.start)
    .map((st) => (st.end - st.start) / 1000 / st.darts.length)
    .sort((a, b) => a - b);
  const mid = paces.length >> 1;
  const secondsPerDart = paces.length ? (paces.length % 2 ? paces[mid]! : (paces[mid - 1]! + paces[mid]!) / 2) : null;

  return {
    sittings: sittings.length,
    buckets,
    warmup,
    tiredness,
    suggestedDarts: tiredness.dropFrom !== null ? tiredness.dropFrom - 1 : null,
    secondsPerDart,
  };
}

/** What the warm-up verdict means, in the same words on the Session curve and in Insights (phase 40). */
export function warmupText(w: SessionCurve['warmup']): string {
  const g = w.gain;
  switch (w.verdict) {
    case 'warms-up': return `Your first 9 darts hit ${Math.abs(Math.round(g! * 100))} points less than darts 10–30, against prediction. Warm up before the darts that count: a round of Around the Clock does it.`;
    case 'ready': return g !== null && g < 0
      ? 'You start sharp: your first 9 darts hit at least as well as the next ones.'
      : 'You are ready from the first dart: the difference to darts 10–30 could be chance.';
    case 'few': return `Needs ${CURVE_MIN_DARTS} aimed darts among the first 9 of your sittings and ${CURVE_MIN_DARTS} among darts 10–30 to judge.`;
  }
}
