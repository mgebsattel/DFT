/** Phase 38 – one plan for every finishing mode: the route, where it comes from, and a "Why?" that explains that same plan. */
import { describe, expect, it } from 'vitest';
import { LEG_MAX_SCORE, adviseLeg, adviseSetup, bestRoute, canFinish, label } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, checkoutDrill, finishDuel, oneTwentyOne, planFor, replay, setupDrill, strategyFrom, x01,
  type CheckoutDrillConfig, type VisitPlan,
} from '@dft/modes';

const plain = strategyFrom({ outRule: 'double' });
const skill = strategyFrom({ outRule: 'double', throwSigma: 17 });
const miss = (n: number) => Array.from({ length: n }, () => ({ type: 'dart' as const, hit: 'Miss' }));
const SCORES = [2, 3, 32, 40, 61, 99, 121, 159, 169, 170, 171, 200, 301, 501];

/** What X01 and 121 suggested before there was one plan. */
function before(o: typeof plain, r: number, d: number, start: number): string[] {
  const route = canFinish(r, d, 'double') ? bestRoute(r, d, o) : null;
  if (route) return route.map(label);
  return (o.throwModel && start <= LEG_MAX_SCORE ? adviseLeg(r, d, o, start) : adviseSetup(r, d, o)).aims.map(label);
}

describe('Phase 38 – one plan', () => {
  it.each([['standard', plain], ['your scatter', skill]] as const)('suggests the same aims as before (%s)', (_, o) => {
    for (const r of SCORES) for (const d of [1, 2, 3]) expect(planFor(o, { remaining: r, dartsLeft: d, visitStart: r, more: true }).route).toEqual(before(o, r, d, r));
  }, 20000);

  it('carries what explains it: the leg engine\'s advice or the set-up advice, with the same aims', () => {
    const leg = planFor(skill, { remaining: 200, dartsLeft: 3, visitStart: 200, more: true });
    if (leg.kind !== 'leg') throw new Error(leg.kind);
    expect(leg.advice.aims.map(label)).toEqual(leg.route);
    expect(leg.advice.reasons.length).toBeGreaterThan(0);
    const setup = planFor(plain, { remaining: 200, dartsLeft: 3, visitStart: 200, more: true });
    if (setup.kind !== 'setup') throw new Error(setup.kind);
    expect(setup.advice.aims.map(label)).toEqual(setup.route);
    // Nothing follows this visit: no leg to plan, only the best leave.
    expect(planFor(skill, { remaining: 200, dartsLeft: 3, visitStart: 200, more: false }).kind).toBe('setup');
    expect(planFor(skill, { remaining: 40, dartsLeft: 3, visitStart: 40, more: true })).toMatchObject({ kind: 'checkout', route: ['D20'] });
  });

  it('every mode gives it, and its old suggestion is the same plan', () => {
    const cfg = { ...DEFAULT_X01_CONFIG, throwSigma: 17 };
    for (const startScore of [40, 121, 301, 501]) {
      const s = x01.init({ ...cfg, startScore });
      const p = x01.advice(s)!;
      expect(x01.hint(s)).toMatchObject({ kind: p.kind === 'checkout' ? 'checkout' : 'setup', route: p.route });
    }
    expect(x01.advice(x01.init({ ...cfg, inRule: 'double' }))).toBeNull(); // not in yet: nothing to plan
    const ladder = oneTwentyOne.init({ ...oneTwentyOne.defaultConfig, start: 200, throwSigma: 17 });
    expect(oneTwentyOne.advice(ladder)!.route).toEqual(oneTwentyOne.plan(ladder));
    const duel = { ...finishDuel.defaultConfig, min: 40, max: 40 };
    expect(finishDuel.advice(finishDuel.init(duel))!.route).toEqual(['D20']);
    expect(finishDuel.advice(replay(finishDuel, duel, miss(3)))).toBeNull(); // the computer's turn
    const su = setupDrill.init({ ...DEFAULT_SETUP_CONFIG, scores: [200], throwSigma: 17 });
    expect(setupDrill.advice(su)).toMatchObject({ kind: 'setup', route: setupDrill.adviceNow(su)!.aims.map(label) });
  });

  it('checkout trainer: with no finish left it plans a good leave; the simulated drill\'s hint stays as it was', () => {
    const drill: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'board', source: { kind: 'fixed', score: 100 }, seed: 1 };
    const s = replay(checkoutDrill, drill, miss(2)); // 100 with one dart
    expect(checkoutDrill.plan(s)).toBeNull();
    const p: VisitPlan = checkoutDrill.advice(s)!;
    expect(p.kind).toBe('setup');
    expect(p.route).toHaveLength(1);
  });
});
