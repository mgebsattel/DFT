/**
 * Phase 27 – heatmap of where your darts land: a smooth density over the board from every dart entered on the board,
 * its hot spot, and which beds your darts end up in.
 */
import { describe, expect, it } from 'vitest';
import { T, aimPoint, label, segmentAt } from '@dft/core';
import { heatBandwidth, heatGrid, landingShares, type Landing } from '@dft/modes';

const at = (x: number, y: number, aim: string | null = 'T20'): Landing => ({ at: { x, y }, hit: label(segmentAt(x, y)), aim, dartInVisit: 0, modeId: 'scoring' });

describe('Phase 27 – heatmap of where your darts land', () => {
  it('blurs less the more darts there are', () => {
    expect(heatBandwidth(10)).toBeGreaterThan(heatBandwidth(100));
    expect(heatBandwidth(100)).toBeGreaterThan(heatBandwidth(2000));
    expect(heatBandwidth(1)).toBeLessThanOrEqual(15);
    expect(heatBandwidth(1e6)).toBeGreaterThanOrEqual(4);
  });

  it('finds your hot spot where most darts land', () => {
    const p = aimPoint(T(20));
    const pts = [
      ...Array.from({ length: 30 }, (_, i) => ({ x: p.x - 4 + (i % 5) * 2, y: p.y - 10 + Math.floor(i / 5) * 2 })),
      ...Array.from({ length: 10 }, (_, i) => ({ x: -60 + i, y: -90 })),
    ];
    const g = heatGrid(pts, { cell: 2, bandwidth: heatBandwidth(pts.length) });
    expect(g.peak).not.toBeNull();
    expect(Math.hypot(g.peak!.x - p.x, g.peak!.y - (p.y - 5))).toBeLessThan(8);
    expect(heatGrid([], { cell: 2 }).peak).toBeNull();
  });

  it('counts which beds your darts land in, off the board included', () => {
    const p = aimPoint(T(20));
    const ls = [at(p.x, p.y), at(p.x, p.y), at(0, 140), at(0, 140), at(0, 140), at(0, 300, null)];
    const shares = landingShares(ls);
    expect(shares[0]).toEqual({ bed: 'S20', darts: 3, share: 0.5 });
    expect(shares.find((s) => s.bed === 'T20')).toEqual({ bed: 'T20', darts: 2, share: 2 / 6 });
    expect(shares.find((s) => s.bed === 'Miss')?.darts).toBe(1);
    expect(shares.reduce((a, s) => a + s.share, 0)).toBeCloseTo(1);
    expect(landingShares([])).toEqual([]);
  });
});
