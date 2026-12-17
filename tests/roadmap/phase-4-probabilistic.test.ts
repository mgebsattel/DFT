/** Phase 4 – probabilistic engine: where darts land, P(checkout), calibration from your darts. */
import { describe, expect, it } from 'vitest';
import {
  BULL, D, MISS, S, T, adviseSetup, bestRoute, chartAgreement, checkoutSolver, explainProbabilities, fitThrowModel,
  decisionTree, formatRoute, gaussianModel, parseSegments, PROBABILITY_TIE, SKILL_LEVELS,
} from '@dft/core';

const route = (s: string) => parseSegments(s)!;

describe('Phase 4 – probabilistic engine', () => {
  it('models where darts land for a given skill level (throw model)', () => {
    const club = gaussianModel(SKILL_LEVELS.club.sigma);
    const pro = gaussianModel(SKILL_LEVELS.pro.sigma);
    for (const aim of [T(20), D(16), S(5), BULL]) {
      const total = club.outcomes(aim).reduce((s, o) => s + o.p, 0);
      expect(total, `${aim.ring}${aim.number}`).toBeCloseTo(1, 6);
    }
    expect(pro.p(T(20), T(20))).toBeGreaterThan(club.p(T(20), T(20)));
    // A treble aim mostly misses into the big single of the same number, then the neighbours.
    expect(club.p(T(20), S(20))).toBeGreaterThan(club.p(T(20), S(1)));
    expect(club.p(T(20), S(1))).toBeGreaterThan(club.p(T(20), S(3)));
    // A missed double mostly lands outside the board or in the single, rarely in a neighbour.
    const missed = 1 - club.p(D(16), D(16));
    expect(club.p(D(16), MISS) + club.p(D(16), S(16))).toBeGreaterThan(0.7 * missed);
  });

  it('computes P(checkout this visit) for every route with re-planning after misses', () => {
    const solver = checkoutSolver(gaussianModel(SKILL_LEVELS.club.sigma));
    const p32 = solver.pFinish(32, 3);
    expect(p32).toBeGreaterThan(solver.pFinish(32, 1));
    expect(solver.pFinish(170, 3)).toBeLessThan(solver.pFinish(100, 3));
    expect(solver.pFinish(169, 3)).toBe(0);
    // Following a route can't beat the optimal policy; the best route reaches it.
    const ranked = solver.rankRoutes(81, 3);
    expect(ranked[0]!.p).toBeCloseTo(solver.pFinish(81, 3), 6);
    expect(ranked.every((r) => r.p <= solver.pFinish(81, 3) + 1e-9)).toBe(true);
    expect(solver.routeP(route('S1 D20'), 41, 3)).toBeGreaterThan(0);
  });

  it('calibrates the throw model from the player\'s own logged darts', () => {
    // Simulate a player at σ = 30 mm throwing 600 darts at T20 / D16 / S19, then fit σ back.
    const truth = gaussianModel(30);
    const aims = [T(20), D(16), S(19), T(19), BULL];
    let seed = 7;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const obs = Array.from({ length: 600 }, (_, i) => {
      const aim = aims[i % aims.length]!;
      let u = rand();
      for (const o of truth.outcomes(aim)) { if ((u -= o.p) <= 0) return { aim, hit: o.segment }; }
      return { aim, hit: truth.outcomes(aim).at(-1)!.segment };
    });
    const fit = fitThrowModel(obs);
    expect(fit.sigma).toBeGreaterThan(25);
    expect(fit.sigma).toBeLessThan(36);
    expect(fit.darts).toBe(600);
    expect(fitThrowModel([]).sigma).toBe(SKILL_LEVELS.club.sigma); // no data: default level
  });

  it('agrees with the reference checkout chart for at least 90% of scores', () => {
    // Charts are written for good players: at strong and pro level the maths should agree.
    for (const level of [SKILL_LEVELS.strong, SKILL_LEVELS.pro]) {
      expect(chartAgreement({ throwModel: gaussianModel(level.sigma) }).rate, level.name).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('explains routes with probabilities ("T19 D12 finishes 23% of visits, T15 D18 19%")', () => {
    const e = explainProbabilities(81, 3, { throwModel: gaussianModel(SKILL_LEVELS.club.sigma) });
    expect(e.routes.length).toBeGreaterThan(1);
    expect(e.routes[0]!.p).toBeGreaterThanOrEqual(e.routes[1]!.p - 0.005);
    expect(e.summary).toMatch(/^\S+( \S+)* finishes 81 in [\d.]+% of visits at this level, \S+( \S+)* in [\d.]+%/);
    // Skill changes the plan, but never to a route that finishes noticeably less often than the standard one.
    const pro = gaussianModel(SKILL_LEVELS.pro.sigma);
    const beginner = gaussianModel(SKILL_LEVELS.beginner.sigma);
    let differ = 0;
    for (let n = 2; n <= 170; n++) {
      const a = bestRoute(n, 3, { throwModel: pro });
      const b = bestRoute(n, 3, { throwModel: beginner });
      if (a && b && formatRoute(a) !== formatRoute(b)) differ++;
      const std = bestRoute(n, 3);
      if (std) {
        const solver = checkoutSolver(beginner);
        expect(solver.routeValue(b!, n, 3).v, `${n}`).toBeGreaterThanOrEqual(solver.routeValue(std, n, 3).v * (1 - PROBABILITY_TIE) - 1e-12);
      }
    }
    expect(differ).toBeGreaterThan(5);
    // The setup advisor uses the same model: it rates leaves by P(checkout next visit).
    const club = { throwModel: gaussianModel(SKILL_LEVELS.club.sigma) };
    const setup = adviseSetup(237, 3, club);
    expect(setup.aims).toHaveLength(3);
    expect(setup.leaveValue).toBeCloseTo(checkoutSolver(club.throwModel).pFinish(setup.leave, 3), 9);
  });
});

describe('Phase 4 – later addition: decision tree for a route', () => {
  const model = gaussianModel(SKILL_LEVELS.club.sigma);

  it('follows your route on a hit and shows what every likely miss leaves and what to do next', () => {
    const t = decisionTree(72, 3, route('T16 D12'), {}, model);
    expect(t).toMatchObject({ remaining: 72, dartsLeft: 3, state: 'play', route: ['T16', 'D12'] });
    const by = new Map(t.branches.map((b) => [b.hit, b]));
    // The darts around T16: the planned hit and its single, the neighbours 8 and 7.
    for (const hit of ['T16', 'S16', 'T8', 'S8', 'T7', 'S7']) expect(by.has(hit)).toBe(true);
    expect(by.get('T16')).toMatchObject({ planned: true, node: { remaining: 24, dartsLeft: 2, route: ['D12'] } });
    expect(by.get('S16')!.node).toMatchObject({ remaining: 56, dartsLeft: 2 });
    expect(by.get('S16')!.node.route).toHaveLength(2);
    expect(by.get('S16')!.planned).toBe(false);
    // Shown branches plus the rest add up to 1.
    expect(t.branches.reduce((n, b) => n + b.p, 0) + t.other).toBeCloseTo(1, 6);
    // Every first-dart miss still leaves a two-dart finish.
    expect(t.missesOnFinish).toBeCloseTo(1, 6);
    expect(t.pFinish).toBeGreaterThan(0.05);
    expect(t.pFinish).toBeLessThan(1);
    // The next dart is in the tree too: after S16 (56), aim S16 for D20.
    const next = by.get('S16')!.node.branches.find((b) => b.planned)!;
    expect(next.node.remaining).toBe(56 - 16);
  });

  it('marks checkouts, busts and what is left after the last dart', () => {
    const t = decisionTree(2, 1, null, {}, model);
    const by = new Map(t.branches.map((b) => [b.hit, b.node]));
    expect(by.get('D1')!.state).toBe('checkout');
    expect(by.get('S1')!.state).toBe('bust');
    expect(by.get('S1')!.remaining).toBe(2); // back to where the visit started
    expect(t.pFinish).toBeCloseTo(model.p(D(1), D(1)), 6);
    const at24 = decisionTree(24, 1, null, {}, model);
    expect(at24.branches.find((b) => b.hit === 'S12')!.node).toMatchObject({ state: 'leave', remaining: 12 });
  });

  it('gives set-up advice where nothing can be finished, and compares your route with the best one', () => {
    const none = decisionTree(169, 3, null, {}, model);
    expect(none.route).toBeNull();
    expect(none.setup!.aims.length).toBeGreaterThan(0);
    expect(none.pFinish).toBe(0);
    expect(none.branches).toEqual([]);
    // A worse route checks out less often than the best one for this scatter.
    const skill = { throwModel: model };
    const best = decisionTree(72, 3, null, skill, model);
    const odd = decisionTree(72, 3, route('S20 S20 D16'), skill, model);
    expect(best.pFinish).toBeGreaterThan(odd.pFinish);
  });
});

