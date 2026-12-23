/**
 * Where your darts land (phase 8): landing positions from every game, measured against the aim point.
 *
 * Board frame: x to the right, y up, in mm from the bull. Per dart the offset from the aim point is also split
 * into "across the ring" (towards / away from the bull: decides treble or single, double or outside) and
 * "along the ring" (clockwise positive: decides a neighbouring number). Big singles have no exact aim point,
 * and darts without a known aim (Cricket without hints) only count for the heat map.
 */
import { aimPoint, label, parseSegment, segmentAt } from '@dft/core';
import { thrownDarts, type StoredSession } from '../calibration';

export interface Landing {
  readonly at: { readonly x: number; readonly y: number };
  readonly hit: string;
  /** What was aimed at; null when unknown. */
  readonly aim: string | null;
  readonly dartInVisit: number;
  readonly modeId: string;
}

/** Your darts with a board position in one session. */
export function landingsOf(s: StoredSession): Landing[] {
  return thrownDarts(s).filter((d) => d.at).map((d) => ({ at: d.at!, hit: d.hit, aim: d.aim, dartInVisit: d.dartInVisit, modeId: s.modeId }));
}

export function landings(sessions: readonly StoredSession[]): Landing[] {
  return sessions.flatMap(landingsOf);
}

export interface Offset {
  readonly aim: string;
  readonly dx: number;
  readonly dy: number;
  /** Away from the bull (+) or towards it (−); null at the bull. */
  readonly across: number | null;
  /** Clockwise (+) or anticlockwise (−); null at the bull. */
  readonly along: number | null;
  readonly hitAim: boolean;
  readonly dartInVisit: number;
}

/** The offset from the aim point, or null when the aim is unknown or a big single. */
export function offsetOf(l: Landing): Offset | null {
  const seg = l.aim ? parseSegment(l.aim) : null;
  if (!seg || seg.ring === 'S' || seg.ring === 'MISS') return null;
  const p = aimPoint(seg);
  const dx = l.at.x - p.x;
  const dy = l.at.y - p.y;
  const r = Math.hypot(p.x, p.y);
  const bull = r < 1;
  const rx = bull ? 0 : p.x / r;
  const ry = bull ? 0 : p.y / r;
  return {
    aim: l.aim!, dx, dy,
    across: bull ? null : dx * rx + dy * ry,
    along: bull ? null : dx * ry - dy * rx,
    hitAim: parseSegment(l.hit) === seg,
    dartInVisit: l.dartInVisit,
  };
}

export interface MeanSd { readonly mean: number; readonly sd: number }

export interface TargetThrow {
  readonly aim: string;
  readonly darts: number;
  readonly meanDistance: number;
  readonly bias: { readonly x: number; readonly y: number };
  readonly hitRate: number;
  /** Mean offset across / along the ring (null at the bull). */
  readonly across: number | null;
  readonly along: number | null;
}

export interface ThrowAnalysis {
  /** Darts with a board position. */
  readonly positioned: number;
  /** Of those, darts measured against an exact aim point. */
  readonly aimed: number;
  readonly meanDistance: number | null;
  /** Half your darts land within this distance of the aim. */
  readonly medianDistance: number | null;
  /** Share of darts within 20 mm of the aim. */
  readonly within20: number | null;
  /** Average offset from the aim (accuracy). */
  readonly bias: { readonly x: number; readonly y: number; readonly mm: number } | null;
  /** The bias in words ("5 mm low, 3 mm right") when it is clearly more than chance; null otherwise. */
  readonly drift: string | null;
  /** Spread around your own average point, RMS radius in mm (precision). */
  readonly grouping: number | null;
  /** Spread left/right and up/down (standard deviation, mm). */
  readonly spread: { readonly sx: number; readonly sy: number } | null;
  readonly across: MeanSd | null;
  readonly along: MeanSd | null;
  readonly perTarget: readonly TargetThrow[];
  /** Mean distance by dart of the visit (1st, 2nd, 3rd). */
  readonly perDart: readonly (number | null)[];
  readonly tips: readonly string[];
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: readonly number[], m = mean(xs)) => Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
const meanSd = (xs: readonly number[]): MeanSd | null => (xs.length >= 2 ? { mean: mean(xs), sd: sd(xs) } : null);
const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** A component of the bias counts as drift when it is at least 2 mm and clearly above chance (2 standard errors). */
function driftWords(bx: number, by: number, sx: number, sy: number, n: number): string | null {
  const real = (b: number, s: number) => Math.abs(b) >= 2 && Math.abs(b) >= (2 * s) / Math.sqrt(n);
  const parts: string[] = [];
  if (real(by, sy)) parts.push(`${Math.abs(by).toFixed(0)} mm ${by < 0 ? 'low' : 'high'}`);
  if (real(bx, sx)) parts.push(`${Math.abs(bx).toFixed(0)} mm ${bx < 0 ? 'left' : 'right'}`);
  return parts.length ? parts.join(', ') : null;
}

export function analyseThrows(ls: readonly Landing[]): ThrowAnalysis {
  const offs = ls.map(offsetOf).filter((o): o is Offset => o !== null);
  const n = offs.length;
  const empty: ThrowAnalysis = {
    positioned: ls.length, aimed: n, meanDistance: null, medianDistance: null, within20: null, bias: null, drift: null,
    grouping: null, spread: null, across: null, along: null, perTarget: [], perDart: [null, null, null], tips: [],
  };
  if (!n) return empty;
  const dist = offs.map((o) => Math.hypot(o.dx, o.dy));
  const dxs = offs.map((o) => o.dx);
  const dys = offs.map((o) => o.dy);
  const bx = mean(dxs);
  const by = mean(dys);
  const sx = n >= 2 ? sd(dxs, bx) : 0;
  const sy = n >= 2 ? sd(dys, by) : 0;
  const grouping = Math.sqrt(mean(offs.map((o) => (o.dx - bx) ** 2 + (o.dy - by) ** 2)));
  const across = meanSd(offs.flatMap((o) => (o.across === null ? [] : [o.across])));
  const along = meanSd(offs.flatMap((o) => (o.along === null ? [] : [o.along])));
  const drift = n >= 5 ? driftWords(bx, by, sx, sy, n) : null;

  const groups = new Map<string, Offset[]>();
  for (const o of offs) { const g = groups.get(o.aim); if (g) g.push(o); else groups.set(o.aim, [o]); }
  const perTarget: TargetThrow[] = [...groups].map(([aim, os]) => {
    const ac = os.flatMap((o) => (o.across === null ? [] : [o.across]));
    const al = os.flatMap((o) => (o.along === null ? [] : [o.along]));
    return {
      aim, darts: os.length,
      meanDistance: mean(os.map((o) => Math.hypot(o.dx, o.dy))),
      bias: { x: mean(os.map((o) => o.dx)), y: mean(os.map((o) => o.dy)) },
      hitRate: os.filter((o) => o.hitAim).length / os.length,
      across: ac.length ? mean(ac) : null,
      along: al.length ? mean(al) : null,
    };
  }).sort((a, b) => b.darts - a.darts);

  const perDart = [0, 1, 2].map((i) => {
    const d = offs.filter((o) => o.dartInVisit === i).map((o) => Math.hypot(o.dx, o.dy));
    return d.length ? mean(d) : null;
  });

  const tips: string[] = [];
  if (n >= 15) {
    if (drift) tips.push(`You land ${drift} on average. A steady offset is easier to fix than scatter: check your release, or move your aim point.`);
    if (across && along && across.sd / along.sd >= 1.3) tips.push('Most misses go across the ring (too high or too low for the bed): usually release and follow-through.');
    else if (across && along && along.sd / across.sd >= 1.3) tips.push('Most misses go along the ring (into the neighbouring numbers): usually stance or the line of the arm.');
    const [d1, , d3] = perDart;
    if (d1 !== null && d3 !== null && d3 - d1 >= 3) tips.push(`Your third dart lands ${(d3 - d1).toFixed(0)} mm further from the aim than your first: blocked lines or rushing.`);
  }

  return {
    positioned: ls.length, aimed: n,
    meanDistance: mean(dist), medianDistance: median(dist), within20: dist.filter((d) => d <= 20).length / n,
    bias: { x: bx, y: by, mm: Math.hypot(bx, by) }, drift, grouping,
    spread: n >= 2 ? { sx, sy } : null, across, along, perTarget, perDart, tips,
  };
}

export interface HeatGrid {
  /** Cell size in mm. */
  readonly cell: number;
  /** Cells per side. */
  readonly size: number;
  /** Half-width of the grid in mm (the grid spans −extent…+extent both ways). */
  readonly extent: number;
  /** Row by row from the top (y = +extent), left to right; sums to 1 (all 0 without darts). */
  readonly values: number[];
  readonly max: number;
  /** Centre of the densest cell (board mm, y up): your hot spot; null without darts. */
  readonly peak: { readonly x: number; readonly y: number } | null;
}

/**
 * Blur (kernel σ in mm) for a heat map of `n` darts (phase 27): wide for a few darts, so they read as a cloud rather
 * than dots, narrower with more, so real structure shows. A rule-of-thumb n^(−1/5) scaling, kept within 4–15 mm.
 */
export function heatBandwidth(n: number): number {
  return Math.min(15, Math.max(4, 25 * Math.max(1, n) ** -0.2));
}

export interface BedShare { readonly bed: string; readonly darts: number; readonly share: number }

/** Which beds your darts landed in (as tapped on the board), most first; off the board is "Miss". */
export function landingShares(ls: readonly Landing[]): BedShare[] {
  const counts = new Map<string, number>();
  for (const l of ls) {
    const bed = label(segmentAt(l.at.x, l.at.y));
    counts.set(bed, (counts.get(bed) ?? 0) + 1);
  }
  return [...counts].map(([bed, darts]) => ({ bed, darts, share: darts / ls.length }))
    .sort((a, b) => b.darts - a.darts || a.bed.localeCompare(b.bed, 'en', { numeric: true }));
}

/** Kernel density of landing points on a grid over the board, for a heat map. */
export function heatGrid(points: readonly { x: number; y: number }[], o: { cell?: number; bandwidth?: number; extent?: number } = {}): HeatGrid {
  const cell = o.cell ?? 5;
  const bw = o.bandwidth ?? 6;
  const extent = o.extent ?? 200;
  const size = Math.ceil((2 * extent) / cell);
  const values = new Array<number>(size * size).fill(0);
  const reach = Math.ceil((3 * bw) / cell);
  for (const p of points) {
    const ci = Math.floor((p.x + extent) / cell);
    const cj = Math.floor((extent - p.y) / cell);
    for (let j = Math.max(0, cj - reach); j <= Math.min(size - 1, cj + reach); j++) {
      const y = extent - (j + 0.5) * cell;
      for (let i = Math.max(0, ci - reach); i <= Math.min(size - 1, ci + reach); i++) {
        const x = -extent + (i + 0.5) * cell;
        values[j * size + i]! += Math.exp(-((x - p.x) ** 2 + (y - p.y) ** 2) / (2 * bw * bw));
      }
    }
  }
  const total = values.reduce((a, b) => a + b, 0);
  let max = 0, top = -1;
  if (total > 0) for (let k = 0; k < values.length; k++) { values[k] = values[k]! / total; if (values[k]! > max) { max = values[k]!; top = k; } }
  const peak = top < 0 ? null : { x: -extent + ((top % size) + 0.5) * cell, y: extent - (Math.floor(top / size) + 0.5) * cell };
  return { cell, size, extent, values, max, peak };
}

// ── Your board (phase 22) ──────────────────────────────────────────────────

/** Darts a target needs before its spread and average miss are drawn. */
export const BOARD_MIN_DARTS = 5;

/**
 * An ellipse in board mm (y up) that holds `coverage` of a 2-D normal spread: centre, semi-axes, and `angle` in
 * degrees as SVG's rotate() takes it (clockwise on screen, so −θ of the board angle).
 */
export interface Ellipse { readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number; readonly angle: number; readonly coverage: number }

/** The ellipse around your landing points that holds about `coverage` of them (null with fewer than BOARD_MIN_DARTS). */
export function spreadEllipse(points: readonly { x: number; y: number }[], coverage = 0.5): Ellipse | null {
  const n = points.length;
  if (n < BOARD_MIN_DARTS) return null;
  const cx = mean(points.map((p) => p.x));
  const cy = mean(points.map((p) => p.y));
  let a = 0, b = 0, c = 0;
  for (const p of points) { a += (p.x - cx) ** 2; b += (p.x - cx) * (p.y - cy); c += (p.y - cy) ** 2; }
  a /= n - 1; b /= n - 1; c /= n - 1;
  const mid = (a + c) / 2, half = Math.sqrt(((a - c) / 2) ** 2 + b * b);
  const l1 = mid + half, l2 = Math.max(0, mid - half);
  const theta = 0.5 * Math.atan2(2 * b, a - c); // long axis, board angle (counter-clockwise, y up)
  const k = Math.sqrt(-2 * Math.log(1 - coverage)); // radius of a 2-D standard normal holding `coverage`
  return { cx, cy, rx: k * Math.sqrt(l1), ry: k * Math.sqrt(l2), angle: (-theta * 180) / Math.PI, coverage };
}

export interface TargetPicture {
  readonly aim: string;
  readonly darts: number;
  /** Where you aim (board mm, y up). */
  readonly aimPoint: { readonly x: number; readonly y: number };
  /** Your average miss from the aim point. */
  readonly bias: { readonly x: number; readonly y: number };
  /** The average miss in words ("6 mm low, 4 mm left") when it is clearly more than chance. */
  readonly drift: string | null;
  /** Where half your darts at this target land. */
  readonly ellipse: Ellipse;
  readonly hitRate: number;
}

/** Every target with an exact aim point and at least `minDarts` landings, most darts first. */
export function boardPicture(ls: readonly Landing[], minDarts = BOARD_MIN_DARTS): TargetPicture[] {
  const groups = new Map<string, { l: Landing; o: Offset }[]>();
  for (const l of ls) {
    const o = offsetOf(l);
    if (!o) continue;
    const g = groups.get(o.aim);
    if (g) g.push({ l, o }); else groups.set(o.aim, [{ l, o }]);
  }
  const out: TargetPicture[] = [];
  for (const [aim, g] of groups) {
    if (g.length < Math.max(minDarts, BOARD_MIN_DARTS)) continue;
    const dxs = g.map((x) => x.o.dx), dys = g.map((x) => x.o.dy);
    const bx = mean(dxs), by = mean(dys);
    const ellipse = spreadEllipse(g.map((x) => x.l.at))!;
    out.push({
      aim, darts: g.length, aimPoint: aimPoint(parseSegment(aim)!), bias: { x: bx, y: by },
      drift: driftWords(bx, by, sd(dxs, bx), sd(dys, by), g.length), ellipse,
      hitRate: g.filter((x) => x.o.hitAim).length / g.length,
    });
  }
  return out.sort((x, y) => y.darts - x.darts || x.aim.localeCompare(y.aim, 'en', { numeric: true }));
}

/** Your board positions from sessions in a period (whole days, by `dayOf`) and modes; simulated darts never count. */
export function landingsIn(
  sessions: readonly (StoredSession & { readonly createdAt: number })[],
  o: { dayOf: (ts: number) => string; period?: { from: string; to: string } | null; modes?: readonly string[] | null },
): Landing[] {
  return landings(sessions.filter((s) => {
    if (o.modes && !o.modes.includes(s.modeId)) return false;
    if (!o.period) return true;
    const d = o.dayOf(s.createdAt);
    return d >= o.period.from && d <= o.period.to;
  }));
}
