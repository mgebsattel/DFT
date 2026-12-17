/** Phase 6 – whole legs and real scatter. */
import { describe, expect, it } from 'vitest';
import {
  BULL, D, MISS, S, T, adviseLeg, adviseSetup, aimPoint, ellipticalModel, fitScatter, gaussianModel, label, legSolver,
  SKILL_LEVELS, type Segment,
} from '@dft/core';
import { DEFAULT_X01_CONFIG, botDarts, isBotTurn, replay, simulateLegs, x01, type X01Event } from '@dft/modes';
import { createMemoryRepositories, exportBundle, importBundle } from '@dft/storage';

const pro = gaussianModel(SKILL_LEVELS.pro.sigma);
const beginner = gaussianModel(SKILL_LEVELS.beginner.sigma);

describe('Phase 6 – whole legs and real scatter', () => {
  it('knows how many visits any score takes to finish (leg engine, 2–501)', () => {
    const p = legSolver(pro);
    const b = legSolver(beginner);
    for (const s of [2, 32, 81, 170, 301, 501]) {
      expect(p.visits(s), `${s}`).toBeGreaterThanOrEqual(1);
      expect(b.visits(s), `${s}`).toBeGreaterThan(p.visits(s));
    }
    expect(p.visits(501)).toBeGreaterThan(p.visits(301));
    expect(p.visits(501)).toBeGreaterThan(4); // nobody averages a 9-darter
    expect(p.visits(501)).toBeLessThan(9);
    expect(p.visits(40)).toBeLessThan(p.visits(41)); // a one-dart finish beats having to set up
    expect(p.visits(169)).toBeGreaterThan(p.visits(170) - 0.5); // a bogey is no better than 170
  });

  it('plans set-ups across visits, never worse than one-visit advice', () => {
    for (const start of [199, 237, 300, 360, 501]) {
      const leg = adviseLeg(start, 3, { throwModel: pro });
      expect(leg.aims.length, `${start}`).toBeGreaterThan(0);
      expect(leg.expectedVisits).toBeCloseTo(legSolver(pro).visits(start), 6);
      const oneVisit = adviseSetup(start, 3, { throwModel: pro }).aims;
      expect(leg.expectedVisits, `${start}`).toBeLessThanOrEqual(legSolver(pro).followValue(oneVisit, start) + 1e-9);
      expect(leg.reasons[0]).toMatch(/visits/);
    }
  });

  it('plays X01 against a computer opponent at a chosen level', () => {
    const cfg = { ...DEFAULT_X01_CONFIG, players: ['You', 'Computer'], bots: { 1: SKILL_LEVELS.strong.sigma } };
    let events: X01Event[] = ['T20', 'T20', 'T20'].map((hit) => ({ type: 'dart', hit }));
    let s = replay(x01, cfg, events);
    expect(isBotTurn(s)).toBe(true);
    const darts = botDarts(s);
    expect(darts.length).toBeGreaterThan(0);
    expect(darts.length).toBeLessThanOrEqual(3);
    expect(botDarts(s)).toEqual(darts); // deterministic: replays and undo give the same darts
    events = [...events, ...darts.map((hit) => ({ type: 'dart' as const, hit }))];
    s = replay(x01, cfg, events);
    expect(isBotTurn(s)).toBe(false);
    // Stronger bots finish legs in fewer darts.
    const strongDarts = simulateLegs(SKILL_LEVELS.pro.sigma, 501, 30, 1).averageDarts;
    const weakDarts = simulateLegs(SKILL_LEVELS.beginner.sigma, 501, 30, 1).averageDarts;
    expect(strongDarts).toBeLessThan(weakDarts);
    expect(strongDarts).toBeGreaterThan(12);
  });

  it('models scatter that is wider in one direction and off-centre (elliptical, with aim bias)', () => {
    const round = ellipticalModel({ sx: 15, sy: 15, bx: 0, by: 0 });
    const tall = ellipticalModel({ sx: 8, sy: 22, bx: 0, by: 0 });
    for (const aim of [T(20), D(16), S(5), BULL]) {
      expect(tall.outcomes(aim).reduce((s, o) => s + o.p, 0)).toBeCloseTo(1, 6);
    }
    // At the top of the board, vertical scatter misses T20 into the single 20, not the neighbours.
    const sideways = (m: typeof round) => m.p(T(20), S(1)) + m.p(T(20), S(5));
    expect(sideways(tall)).toBeLessThan(sideways(round));
    // Throwing low at D20 drops into the single 20; throwing high goes off the board.
    const low = ellipticalModel({ sx: 10, sy: 10, bx: 0, by: -6 });
    const high = ellipticalModel({ sx: 10, sy: 10, bx: 0, by: 6 });
    expect(low.p(D(20), S(20))).toBeGreaterThan(high.p(D(20), S(20)));
    expect(low.p(D(20), MISS)).toBeLessThan(high.p(D(20), MISS));
    // The circular model is the special case sx = sy, no bias.
    expect(round.p(T(20), T(20))).toBeCloseTo(gaussianModel(15).p(T(20), T(20)), 3);
  });

  it('fits scatter and bias from where darts landed (positions from the dartboard input)', () => {
    let seed = 3;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
    const truth = { sx: 9, sy: 18, bx: 2, by: -5 };
    const aims: Segment[] = [T(20), T(19), D(16), BULL];
    const darts = Array.from({ length: 2000 }, (_, i) => {
      const aim = aims[i % aims.length]!;
      const a = aimPoint(aim);
      return { aim, x: a.x + truth.bx + truth.sx * normal(), y: a.y + truth.by + truth.sy * normal() };
    });
    const fit = fitScatter(darts);
    expect(fit.sx).toBeGreaterThan(7.5); expect(fit.sx).toBeLessThan(10.5);
    expect(fit.sy).toBeGreaterThan(16); expect(fit.sy).toBeLessThan(20);
    expect(fit.bx).toBeGreaterThan(1); expect(fit.bx).toBeLessThan(3);
    expect(fit.by).toBeGreaterThan(-6); expect(fit.by).toBeLessThan(-4);
    expect(label(aims[0]!)).toBe('T20');
  });

  it('exports and imports settings along with sessions (optional)', async () => {
    const a = createMemoryRepositories();
    const b = createMemoryRepositories();
    const s = await a.settings.load();
    await a.settings.save({ ...s, favouriteDoubles: [16], engine: 'skill', throwSigma: 11, skillSource: 'strong' });
    const bundle = await exportBundle(a, { settings: true });
    await importBundle(b, bundle); // sessions only by default
    expect((await b.settings.load()).favouriteDoubles).toEqual([]);
    const r = await importBundle(b, bundle, { settings: true });
    expect(r.settings).toBe(true);
    expect(await b.settings.load()).toMatchObject({ favouriteDoubles: [16], engine: 'skill', throwSigma: 11 });
  });
});
