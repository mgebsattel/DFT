/**
 * Phase 26 – where to aim map: for every spot on the board, what a dart aimed there is worth with your scatter
 * (points per dart, or your chance to check out a score), so you see the best spot and how forgiving it is.
 */
import { describe, expect, it } from 'vitest';
import { D, T, aimPoint, checkoutAimMap, expectedPoints, gaussianModel, pointsAimMap, segmentAt } from '@dft/core';

const circ = (s: number) => ({ sx: s, sy: s, bx: 0, by: 0 });
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('Phase 26 – where to aim map', () => {
  it('values every aim point by expected points, matching the throw model at the targets', () => {
    const m = pointsAimMap(circ(10));
    const t20 = aimPoint(T(20));
    expect(m.at(t20.x, t20.y)!).toBeCloseTo(expectedPoints(T(20), gaussianModel(10)), 0);
    expect(m.at(0, 300)).toBeNull(); // off the board
    expect(m.best.value).toBeGreaterThanOrEqual(m.at(t20.x, t20.y)! - 1e-9);
    expect(m.min).toBeLessThan(m.max);
  });

  it('puts the best spot in T20 for a tight throw and away from it for a wide one', () => {
    const tight = pointsAimMap(circ(5));
    expect(segmentAt(tight.best.x, tight.best.y)).toBe(T(20));
    const wide = pointsAimMap(circ(35));
    expect(dist(wide.best, aimPoint(T(20)))).toBeGreaterThan(40);
    expect(wide.best.x).toBeLessThan(0); // the lower left, where the neighbours are high numbers too
    expect(wide.best.y).toBeLessThan(aimPoint(T(20)).y);
  });

  it('moves the best spot against your bias', () => {
    const plain = pointsAimMap(circ(8));
    const right = pointsAimMap({ sx: 8, sy: 8, bx: 12, by: 0 }); // darts land 12 mm right of the aim
    expect(right.best.x).toBeCloseTo(plain.best.x - 12, -1);
    expect(right.best.value).toBeCloseTo(plain.best.value, 1);
  });

  it('maps your chance to check out a score', () => {
    const model = gaussianModel(12);
    const one = checkoutAimMap(model, 32, 1);
    const d16 = aimPoint(D(16));
    expect(one.at(d16.x, d16.y)!).toBeCloseTo(model.p(D(16), D(16)), 1);
    expect(dist(one.best, d16)).toBeLessThan(8);
    const three = checkoutAimMap(model, 40, 3);
    expect(three.best.value).toBeGreaterThan(one.best.value);
    expect(three.best.value).toBeLessThanOrEqual(1);
    expect(() => checkoutAimMap(model, 1, 3)).toThrow();
  });
});
