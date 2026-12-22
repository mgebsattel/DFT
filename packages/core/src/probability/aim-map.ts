/**
 * Where to aim map (phase 26): what a dart aimed at any spot is worth with a given scatter. The value of where a dart
 * lands (its points, or your chance to check out from there) is rasterised over the board, blurred with the throw's
 * Gaussian (axis-aligned, so one pass across and one up/down), and read back shifted by the bias: a dart aimed at
 * `a` lands around `a + bias`.
 */
import { scoreOf, type Segment } from '../board/segment';
import { applyDart, type OutRule } from '../rules/x01-rules';
import { checkoutSolver } from './checkout-dp';
import { RADII, segmentAt } from './geometry';
import type { ThrowModel, ThrowSpec } from './throw-model';

export interface AimMap {
  /** Grid spacing in mm. */
  readonly step: number;
  /** Aim points per side; cell (i, j) aims at x = −R + i·step, y = R − j·step (row 0 at the top). */
  readonly size: number;
  /** Half the width covered: the board's double ring. */
  readonly radius: number;
  /** Row-major values; NaN off the board. */
  readonly values: Float32Array;
  readonly min: number;
  readonly max: number;
  readonly best: { readonly x: number; readonly y: number; readonly value: number };
  /** Value of aiming at (x, y) in board mm (y up); null off the board. */
  at(x: number, y: number): number | null;
}

const STEP = 2;
const SUB = 2; // value samples per raster cell and axis

function kernel(sigma: number): Float64Array {
  const k = Math.max(1, Math.ceil((3.5 * sigma) / STEP));
  const w = new Float64Array(2 * k + 1);
  let sum = 0;
  for (let i = -k; i <= k; i++) { const v = Math.exp(-((i * STEP) ** 2) / (2 * sigma * sigma)); w[i + k] = v; sum += v; }
  for (let i = 0; i < w.length; i++) w[i]! /= sum;
  return w;
}

/** The map for any value of a landing segment. */
export function aimMap(spec: ThrowSpec, valueOf: (seg: Segment) => number): AimMap {
  const R = RADII.doubleOut;
  const pad = 3.5 * Math.max(spec.sx, spec.sy) + Math.max(Math.abs(spec.bx), Math.abs(spec.by)) + 2 * STEP;
  const L = R + pad;
  const n = Math.ceil((2 * L) / STEP) + 1;
  const cache = new Map<Segment, number>();
  const val = (s: Segment) => { let v = cache.get(s); if (v === undefined) { v = valueOf(s); cache.set(s, v); } return v; };

  // Raster of landing values (x across, y up from −L), averaged over SUB×SUB samples per cell.
  const raster = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let a = 0; a < SUB; a++) for (let b = 0; b < SUB; b++) {
        const x = -L + i * STEP + ((a + 0.5) / SUB - 0.5) * STEP;
        const y = -L + j * STEP + ((b + 0.5) / SUB - 0.5) * STEP;
        v += Math.hypot(x, y) > R ? 0 : val(segmentAt(x, y));
      }
      raster[j * n + i] = v / (SUB * SUB);
    }
  }
  // Blur across (sx), then up/down (sy).
  const blur = (src: Float64Array, w: Float64Array, across: boolean) => {
    const out = new Float64Array(n * n);
    const k = (w.length - 1) / 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let s = 0;
      for (let t = -k; t <= k; t++) {
        const ii = across ? i + t : i, jj = across ? j : j + t;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        s += w[t + k]! * src[jj * n + ii]!;
      }
      out[j * n + i] = s;
    }
    return out;
  };
  const blurred = blur(blur(raster, kernel(spec.sx), true), kernel(spec.sy), false);
  const sample = (x: number, y: number) => {
    // Bilinear read of the blurred raster at landing point (x, y).
    const fx = (x + L) / STEP, fy = (y + L) / STEP;
    const i0 = Math.max(0, Math.min(n - 2, Math.floor(fx))), j0 = Math.max(0, Math.min(n - 2, Math.floor(fy)));
    const dx = fx - i0, dy = fy - j0;
    const g = (i: number, j: number) => blurred[j * n + i]!;
    return (g(i0, j0) * (1 - dx) + g(i0 + 1, j0) * dx) * (1 - dy) + (g(i0, j0 + 1) * (1 - dx) + g(i0 + 1, j0 + 1) * dx) * dy;
  };

  const size = Math.round((2 * R) / STEP) + 1;
  const values = new Float32Array(size * size);
  let min = Infinity, max = -Infinity;
  let best = { x: 0, y: 0, value: -Infinity };
  for (let j = 0; j < size; j++) {
    const y = R - j * STEP;
    for (let i = 0; i < size; i++) {
      const x = -R + i * STEP;
      if (Math.hypot(x, y) > R) { values[j * size + i] = NaN; continue; }
      const v = sample(x + spec.bx, y + spec.by);
      values[j * size + i] = v;
      if (v < min) min = v;
      if (v > max) max = v;
      if (v > best.value) best = { x, y, value: v };
    }
  }
  // Refine the best spot between grid points (0.25 mm around the best cell).
  const coarse = best;
  for (let dx = -STEP; dx <= STEP; dx += 0.25) for (let dy = -STEP; dy <= STEP; dy += 0.25) {
    const x = coarse.x + dx, y = coarse.y + dy;
    if (Math.hypot(x, y) > R) continue;
    const v = sample(x + spec.bx, y + spec.by);
    if (v > best.value) best = { x, y, value: v };
  }
  max = Math.max(max, best.value);
  return Object.freeze({
    step: STEP, size, radius: R, values, min, max, best: Object.freeze(best),
    at(x: number, y: number) {
      if (Math.hypot(x, y) > R) return null;
      return sample(x + spec.bx, y + spec.by);
    },
  });
}

/** Points per dart for every aim point. */
export function pointsAimMap(spec: ThrowSpec): AimMap {
  return aimMap(spec, scoreOf);
}

/** Chance to check out `score` this visit with `darts` left, aiming the first dart at each point and playing best after. */
export function checkoutAimMap(model: ThrowModel, score: number, darts: number, outRule: OutRule = 'double'): AimMap {
  if (!Number.isInteger(score) || score < 2 || score > 180 || darts < 1 || darts > 3) throw new RangeError(`No checkout map for ${score} with ${darts} darts`);
  const solver = checkoutSolver(model, outRule);
  return aimMap(model.spec, (seg) => {
    const r = applyDart(score, seg, outRule);
    if (r.kind === 'finished') return 1;
    if (r.kind === 'bust' || darts === 1) return 0;
    return solver.state(r.remaining, darts - 1, score).p;
  });
}
