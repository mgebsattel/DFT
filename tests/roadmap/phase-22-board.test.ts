/**
 * Phase 22 – your board: where your darts land for each target, with your average miss and your spread as an ellipse
 * (its real shape and tilt), filtered by period and mode.
 */
import { describe, expect, it } from 'vitest';
import { D, T, aimPoint, label, segmentAt } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, boardPicture, checkoutDrill, landingsIn, nextRandom, scoring, spreadEllipse, type DatedSession } from '@dft/modes';

/** Deterministic normal pairs (Box–Muller). */
function normals(n: number, seed = 1): [number, number][] {
  let s = seed;
  const u = () => { const r = nextRandom(s); s = r.state; return Math.max(1e-9, r.value); };
  return Array.from({ length: n }, () => {
    const a = Math.sqrt(-2 * Math.log(u())), b = 2 * Math.PI * u();
    return [a * Math.cos(b), a * Math.sin(b)];
  });
}

const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);

/** Darts aimed at `aim`, landing at aim point + (bx, by) + noise (sx, sy). */
function throwsAt(aim: string, n: number, o: { bx?: number; by?: number; sx?: number; sy?: number; seed?: number } = {}) {
  const seg = aim === 'T20' ? T(20) : aim === 'D16' ? D(16) : T(19);
  const p = aimPoint(seg);
  return normals(n, o.seed ?? 3).map(([u, v]) => {
    const x = p.x + (o.bx ?? 0) + u * (o.sx ?? 6), y = p.y + (o.by ?? 0) + v * (o.sy ?? 6);
    return { type: 'dart', hit: label(segmentAt(x, y)), aim, at: { x, y } };
  });
}

const scoringSession = (id: string, day: string, events: unknown[]): DatedSession =>
  ({ id, modeId: scoring.id, createdAt: at(day), updatedAt: at(day), config: { aim: 'T20', rounds: null }, events });

describe('Phase 22 – your board', () => {
  it('fits an ellipse with the spread\'s shape and tilt', () => {
    const flat = spreadEllipse(normals(400).map(([u, v]) => ({ x: 10 * u, y: 4 * v })))!;
    expect(flat.rx / flat.ry).toBeGreaterThan(2);
    expect(Math.abs(((flat.angle % 180) + 180) % 180 - 0) < 10 || Math.abs(((flat.angle % 180) + 180) % 180 - 180) < 10).toBe(true);
    const tilted = spreadEllipse(normals(400).map(([u, v]) => ({ x: 7 * u - 2 * v, y: 7 * u + 2 * v })))!; // long axis along y = x
    const a = ((tilted.angle % 180) + 180) % 180;
    // SVG angles turn clockwise with y down; y = x in board coordinates is −45° on screen.
    expect(Math.abs(a - 135)).toBeLessThan(10);
    expect(spreadEllipse([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBeNull(); // too few darts
  });

  it('the ellipse holds about half your darts', () => {
    const pts = normals(2000, 9).map(([u, v]) => ({ x: 20 + 8 * u, y: -5 + 3 * v + 2 * u }));
    const e = spreadEllipse(pts)!;
    expect(e.coverage).toBe(0.5);
    const rad = (-e.angle * Math.PI) / 180; // back to board coordinates (y up)
    const inside = pts.filter((p) => {
      const dx = p.x - e.cx, dy = p.y - e.cy;
      const u = dx * Math.cos(rad) + dy * Math.sin(rad), v = -dx * Math.sin(rad) + dy * Math.cos(rad);
      return (u / e.rx) ** 2 + (v / e.ry) ** 2 <= 1;
    }).length / pts.length;
    expect(inside).toBeGreaterThan(0.45);
    expect(inside).toBeLessThan(0.55);
  });

  it('describes each target: average miss in words, spread, and only targets with enough darts', () => {
    const ls = landingsIn([scoringSession('a', '2026-11-02', [...throwsAt('D16', 60, { bx: -5, by: -7, sx: 5, sy: 9 }), ...throwsAt('T19', 3)])], { dayOf });
    const pic = boardPicture(ls);
    expect(pic.map((t) => t.aim)).toEqual(['D16']); // T19 has too few darts
    const d16 = pic[0]!;
    expect(d16.darts).toBe(60);
    expect(d16.drift).toMatch(/low/);
    expect(d16.drift).toMatch(/left/);
    expect(d16.bias.x).toBeLessThan(-3);
    expect(d16.ellipse.cx).toBeCloseTo(aimPoint(D(16)).x + d16.bias.x, 5);
    expect(d16.ellipse.ry).toBeGreaterThan(0);
    expect(d16.hitRate).toBeGreaterThanOrEqual(0);
  });

  it('filters by period and mode, and leaves simulated darts out', () => {
    const sessions: DatedSession[] = [
      scoringSession('old', '2026-10-01', throwsAt('T20', 20)),
      scoringSession('new', '2026-11-20', throwsAt('T20', 30, { seed: 5 })),
      { id: 'drill', modeId: checkoutDrill.id, createdAt: at('2026-11-21'), updatedAt: at('2026-11-21'), config: { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: 10, source: { kind: 'fixed', score: 32 } }, events: throwsAt('D16', 6) },
      { id: 'sim', modeId: checkoutDrill.id, createdAt: at('2026-11-21'), updatedAt: at('2026-11-21'), config: { ...DEFAULT_DRILL_CONFIG, style: 'sim', throwSigma: 15, rounds: 10, source: { kind: 'fixed', score: 32 } }, events: throwsAt('D16', 6) },
    ];
    expect(landingsIn(sessions, { dayOf })).toHaveLength(56);
    expect(landingsIn(sessions, { dayOf, period: { from: '2026-11-01', to: '2026-11-30' } })).toHaveLength(36);
    expect(landingsIn(sessions, { dayOf, modes: [scoring.id] })).toHaveLength(50);
  });
});
