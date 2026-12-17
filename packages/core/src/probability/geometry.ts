/** Board geometry in millimetres (regulation board), centre at (0, 0), y pointing up. */
import { CLOCKWISE } from '../board/board-layout';
import { BULL, D, MISS, OUTER_BULL, S, T, type Segment } from '../board/segment';

export const RADII = Object.freeze({
  bull: 6.35,
  outerBull: 15.9,
  trebleIn: 99,
  trebleOut: 107,
  doubleIn: 162,
  doubleOut: 170,
});

/** Angle of a number's centre line, radians clockwise from the top. */
export function numberAngle(n: number): number {
  const i = CLOCKWISE.indexOf(n);
  if (i < 0) throw new RangeError(`Not a board number: ${n}`);
  return (i * Math.PI) / 10;
}

/** The segment a dart at (x, y) lands in. */
export function segmentAt(x: number, y: number): Segment {
  const r = Math.hypot(x, y);
  if (r <= RADII.bull) return BULL;
  if (r <= RADII.outerBull) return OUTER_BULL;
  if (r > RADII.doubleOut) return MISS;
  let a = Math.atan2(x, y); // clockwise from the top
  if (a < 0) a += 2 * Math.PI;
  const n = CLOCKWISE[Math.round(a / (Math.PI / 10)) % 20]!;
  if (r >= RADII.doubleIn) return D(n);
  if (r >= RADII.trebleIn && r <= RADII.trebleOut) return T(n);
  return S(n);
}

export function pointAt(n: number, radius: number): { x: number; y: number } {
  const a = numberAngle(n);
  return { x: radius * Math.sin(a), y: radius * Math.cos(a) };
}

/** Radial middle of each ring. */
export const RING_RADIUS = Object.freeze({
  T: (RADII.trebleIn + RADII.trebleOut) / 2,
  D: (RADII.doubleIn + RADII.doubleOut) / 2,
  /** Big singles: candidates for the inner and outer single; the model picks the better one per skill. */
  S: [58, 80, 134] as const,
});
