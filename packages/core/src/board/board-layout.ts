import type { Segment } from './segment';

/** Numbers clockwise starting at the top of the board. */
export const CLOCKWISE: readonly number[] = Object.freeze([
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
]);

const POSITION = new Map<number, number>(CLOCKWISE.map((n, i) => [n, i]));

function position(n: number): number {
  const p = POSITION.get(n);
  if (p === undefined) throw new RangeError(`Not a board number: ${n}`);
  return p;
}

/** The two numbers left (anticlockwise) and right (clockwise) of `n`, e.g. 20 → [5, 1]. */
export function neighbours(n: number): [left: number, right: number] {
  const p = position(n);
  return [CLOCKWISE[(p + 19) % 20]!, CLOCKWISE[(p + 1) % 20]!];
}

/** How many segments apart two numbers are around the board (0–10). */
export function segmentDistance(a: number, b: number): number {
  const d = Math.abs(position(a) - position(b));
  return Math.min(d, 20 - d);
}

/**
 * Approximate areas in mm² on a standard board (regulation radii: bull 6.35, outer bull 15.9,
 * treble 99–107, double 162–170). Used to judge how hard a target is to hit.
 */
export const SEGMENT_AREA_MM2: Readonly<Record<Segment['ring'], number>> = Object.freeze({
  S: Math.PI * ((99 ** 2 - 15.9 ** 2) + (162 ** 2 - 107 ** 2)) / 20, // inner + outer single ≈ 3 818
  T: (Math.PI * (107 ** 2 - 99 ** 2)) / 20, // ≈ 259
  D: (Math.PI * (170 ** 2 - 162 ** 2)) / 20, // ≈ 417
  SB: Math.PI * (15.9 ** 2 - 6.35 ** 2), // ≈ 668
  DB: Math.PI * 6.35 ** 2, // ≈ 127
  MISS: 0,
});
