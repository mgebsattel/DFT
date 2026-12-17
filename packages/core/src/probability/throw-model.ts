/**
 * Throw model: where a dart aimed at a target lands. v2 from the design: a circular 2D Gaussian scatter
 * (σ in mm) around the aim point, integrated over the real board geometry.
 */
import { ALL_TARGETS, type Segment } from '../board/segment';
import { RING_RADIUS, pointAt, segmentAt } from './geometry';

export interface LandingOutcome { readonly segment: Segment; readonly p: number }

export interface ThrowModel {
  /** Stable id, part of cache keys. */
  readonly id: string;
  /** Scatter in mm (standard deviation per axis; for an elliptical model the geometric mean). */
  readonly sigma: number;
  /** Full scatter shape. */
  readonly spec: ThrowSpec;
  /** Where a dart aimed at `aim` lands, most likely first. Probabilities sum to 1. */
  outcomes(aim: Segment): readonly LandingOutcome[];
  p(aim: Segment, hit: Segment): number;
}

/**
 * Reference levels, set by how often each hits T20 (D16 / bull in brackets):
 * pro ≈ 41% (43% / 34%), strong ≈ 25% (28% / 14%), club ≈ 12% (16% / 7%), beginner ≈ 4% (7% / 3%).
 */
export const SKILL_LEVELS = Object.freeze({
  pro: { id: 'pro', name: 'Pro', sigma: 7 },
  strong: { id: 'strong', name: 'Strong', sigma: 11 },
  club: { id: 'club', name: 'Club', sigma: 17 },
  beginner: { id: 'beginner', name: 'Beginner', sigma: 28 },
});
export type SkillLevelId = keyof typeof SKILL_LEVELS;

/** Grid quadrature: points per axis over ±3.5σ. */
const GRID = 49;
const SPAN = 3.5;

/**
 * Scatter shape in mm: standard deviation across (sx) and up/down (sy), and a systematic offset of where
 * darts land relative to the aim point (bx right, by up). Board coordinates, so "throws low" is by < 0 everywhere.
 */
export interface ThrowSpec { readonly sx: number; readonly sy: number; readonly bx: number; readonly by: number }

function scatter(x0: number, y0: number, t: ThrowSpec): Map<Segment, number> {
  const out = new Map<Segment, number>();
  const step = (2 * SPAN) / (GRID - 1);
  let total = 0;
  for (let i = 0; i < GRID; i++) {
    const u = -SPAN + i * step;
    for (let j = 0; j < GRID; j++) {
      const v = -SPAN + j * step;
      const w = Math.exp(-(u * u + v * v) / 2);
      const seg = segmentAt(x0 + t.bx + u * t.sx, y0 + t.by + v * t.sy);
      out.set(seg, (out.get(seg) ?? 0) + w);
      total += w;
    }
  }
  for (const [k, v] of out) out.set(k, v / total);
  return out;
}

function aimPoints(aim: Segment): { x: number; y: number }[] {
  switch (aim.ring) {
    case 'T': return [pointAt(aim.number!, RING_RADIUS.T)];
    case 'D': return [pointAt(aim.number!, RING_RADIUS.D)];
    case 'S': return RING_RADIUS.S.map((r) => pointAt(aim.number!, r));
    case 'SB': case 'DB': return [{ x: 0, y: 0 }];
    case 'MISS': return [];
  }
}

/** The point a player aims at for a target (big singles: the outer single). */
export function aimPoint(aim: Segment): { x: number; y: number } {
  const pts = aimPoints(aim);
  return pts[pts.length - 1] ?? { x: 0, y: 0 };
}

const modelCache = new Map<string, ThrowModel>();
const half = (v: number) => Math.round(v * 2) / 2;

function buildModel(id: string, spec: ThrowSpec): ThrowModel {
  const hit = modelCache.get(id);
  if (hit) return hit;
  const table = new Map<Segment, readonly LandingOutcome[]>();
  const lookup = new Map<Segment, Map<Segment, number>>();
  for (const aim of ALL_TARGETS) {
    // For big singles, aim where this player hits the single most often (inner or outer single).
    let best: Map<Segment, number> | null = null;
    for (const pt of aimPoints(aim)) {
      const m = scatter(pt.x, pt.y, spec);
      if (!best || (m.get(aim) ?? 0) > (best.get(aim) ?? 0)) best = m;
    }
    const list = [...best!].map(([segment, p]) => ({ segment, p })).sort((a, b) => b.p - a.p);
    table.set(aim, Object.freeze(list));
    lookup.set(aim, best!);
  }
  const model: ThrowModel = Object.freeze({
    id,
    sigma: Math.sqrt(spec.sx * spec.sy),
    spec: Object.freeze({ ...spec }),
    outcomes: (aim: Segment) => table.get(aim) ?? [],
    p: (aim: Segment, h: Segment) => lookup.get(aim)?.get(h) ?? 0,
  });
  if (modelCache.size > 64) modelCache.clear();
  modelCache.set(id, model);
  return model;
}

/** A circular Gaussian throw model with scatter `sigma` mm. Cached per σ (rounded to 0.5 mm). */
export function gaussianModel(sigma: number): ThrowModel {
  const s = Math.max(2, half(sigma));
  return buildModel(`gauss-${s}`, { sx: s, sy: s, bx: 0, by: 0 });
}

/** Elliptical scatter with aim bias (phase 6). Equal axes and no bias give the circular model. */
export function ellipticalModel(spec: ThrowSpec): ThrowModel {
  const t = { sx: Math.max(2, half(spec.sx)), sy: Math.max(2, half(spec.sy)), bx: half(spec.bx), by: half(spec.by) };
  if (t.sx === t.sy && t.bx === 0 && t.by === 0) return gaussianModel(t.sx);
  return buildModel(`ell-${t.sx}-${t.sy}-${t.bx}-${t.by}`, t);
}

/**
 * A model that hits each double as often as you measurably do (phase 15): for a dart aimed at a double (25 = the
 * bull), the chance of hitting it is the base chance × your ratio (capped at 95%), and the rest of the base
 * outcomes share what is left in proportion. Everything else is the base model.
 */
export function personalModel(base: ThrowModel, ratios: Readonly<Record<number, number>>): ThrowModel {
  const entries = Object.entries(ratios).map(([k, r]) => [Number(k), r] as const).filter(([, r]) => r !== 1).sort((a, b) => a[0] - b[0]);
  if (!entries.length) return base;
  const id = `${base.id}|d:${entries.map(([k, r]) => `${k}=${r}`).join(',')}`;
  const hit = modelCache.get(id);
  if (hit) return hit;
  const ratioOf = new Map(entries);
  const table = new Map<Segment, readonly LandingOutcome[]>();
  const lookup = new Map<Segment, Map<Segment, number>>();
  for (const aim of ALL_TARGETS) {
    const n = aim.ring === 'DB' ? 25 : aim.ring === 'D' ? aim.number! : null;
    const r = n === null ? undefined : ratioOf.get(n);
    if (r === undefined) continue;
    const p0 = base.p(aim, aim);
    const p1 = Math.min(0.95, p0 * r);
    const rest = 1 - p0 > 0 ? (1 - p1) / (1 - p0) : 0;
    const list = base.outcomes(aim).map((o) => ({ segment: o.segment, p: o.segment === aim ? p1 : o.p * rest })).sort((a, b) => b.p - a.p);
    table.set(aim, Object.freeze(list));
    lookup.set(aim, new Map(list.map((o) => [o.segment, o.p])));
  }
  const model: ThrowModel = Object.freeze({
    id,
    sigma: base.sigma,
    spec: base.spec,
    outcomes: (aim: Segment) => table.get(aim) ?? base.outcomes(aim),
    p: (aim: Segment, h: Segment) => (lookup.has(aim) ? lookup.get(aim)!.get(h) ?? 0 : base.p(aim, h)),
  });
  if (modelCache.size > 64) modelCache.clear();
  modelCache.set(id, model);
  return model;
}

/** The model for a stored skill: an elliptical spec if there is one, else the circular σ; with your measured doubles if given. */
export function throwModelFor(skill: { throwSigma?: number | null; throwSpec?: ThrowSpec | null; doubleRatios?: Readonly<Record<number, number>> | null }): ThrowModel | undefined {
  const base = skill.throwSpec ? ellipticalModel(skill.throwSpec) : skill.throwSigma ? gaussianModel(skill.throwSigma) : undefined;
  return base && skill.doubleRatios && Object.keys(skill.doubleRatios).length ? personalModel(base, skill.doubleRatios) : base;
}

/** A dart that landed at a known position (dartboard input), with the target the player aimed at. */
export interface PositionedDart { readonly aim: Segment; readonly x: number; readonly y: number }

/**
 * Fit scatter and bias from landing positions: per axis, the mean offset from the aim point (bias) and the
 * standard deviation (scatter). Big singles are left out: where in the single a player aims isn't known.
 */
export function fitScatter(darts: readonly PositionedDart[]): ThrowSpec & { readonly darts: number } {
  const used = darts.filter((d) => d.aim.ring !== 'S' && d.aim.ring !== 'MISS');
  if (used.length < 2) {
    const s = SKILL_LEVELS.club.sigma;
    return { sx: s, sy: s, bx: 0, by: 0, darts: used.length };
  }
  const dx = used.map((d) => d.x - aimPoint(d.aim).x);
  const dy = used.map((d) => d.y - aimPoint(d.aim).y);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const sd = (a: number[], m: number) => Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
  const bx = mean(dx);
  const by = mean(dy);
  return { sx: Math.max(2, sd(dx, bx)), sy: Math.max(2, sd(dy, by)), bx, by, darts: used.length };
}

/** A dart the player threw and the target they (most likely) aimed at. */
export interface AimedDart {
  readonly aim: Segment;
  readonly hit: Segment;
  /** Landing position in board mm, when entered on the dartboard. */
  readonly at?: { readonly x: number; readonly y: number };
}

export interface FittedModel {
  readonly sigma: number;
  readonly darts: number;
  readonly model: ThrowModel;
}

/**
 * Fit σ to a player's darts by maximum likelihood (golden-section search over 3–90 mm).
 * A small floor keeps one freak dart from dominating. No darts → the club level.
 */
export function fitThrowModel(darts: readonly AimedDart[]): FittedModel {
  if (darts.length === 0) {
    const sigma = SKILL_LEVELS.club.sigma;
    return { sigma, darts: 0, model: gaussianModel(sigma) };
  }
  const ll = (sigma: number) => {
    const m = gaussianModel(sigma);
    return darts.reduce((s, d) => s + Math.log(Math.max(m.p(d.aim, d.hit), 1e-4)), 0);
  };
  let lo = 3;
  let hi = 90;
  const g = (Math.sqrt(5) - 1) / 2;
  let a = hi - g * (hi - lo);
  let b = lo + g * (hi - lo);
  let fa = ll(a);
  let fb = ll(b);
  while (hi - lo > 0.5) {
    if (fa > fb) { hi = b; b = a; fb = fa; a = hi - g * (hi - lo); fa = ll(a); }
    else { lo = a; a = b; fa = fb; b = lo + g * (hi - lo); fb = ll(b); }
  }
  const sigma = Math.round(((lo + hi) / 2) * 2) / 2;
  return { sigma, darts: darts.length, model: gaussianModel(sigma) };
}

/** Hit rates a player at σ would have on common targets, for showing a level in words. */
export function hitRates(model: ThrowModel) {
  const at = (s: Segment) => model.p(s, s);
  return {
    t20: at(ALL_TARGETS[19]!), // T20
    d16: at(ALL_TARGETS[20 + 15]!), // D16
    bull: at(ALL_TARGETS[61]!),
  };
}
