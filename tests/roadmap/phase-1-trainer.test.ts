/** Phase 1 – checkout trainer MVP: drill logic, sessions and history (UI specs live in apps/web/test). */
import { describe, expect, it } from 'vitest';
import { bestRoute, finishPool, finishableWithin, formatRoute, judgeRoute, parseSegments, routeCredit } from '@dft/core';
import { checkoutDrill, finishStats, MODE_REGISTRY, replay, visitsPerFinish, type CheckoutDrillConfig, type DrillEvent } from '@dft/modes';
import { MemorySessionRepository } from '@dft/storage';

const base: CheckoutDrillConfig = {
  source: { kind: 'random', min: 41, max: 100, excludeBogeys: true },
  style: 'board',
  dartsPerVisit: 3,
  outRule: 'double',
  rounds: 5,
  seed: 42,
  favouriteDoubles: [],
};

describe('Phase 1 – checkout trainer', () => {
  it('asks for random finishes inside the chosen range', () => {
    let state = checkoutDrill.init({ ...base, rounds: 30, style: 'quiz' });
    const pool = new Set(finishPool({ min: 41, max: 100 }));
    for (let i = 0; i < 30; i++) {
      expect(pool.has(state.current!.score)).toBe(true);
      state = checkoutDrill.apply(state, { type: 'skip' });
    }
  });

  it('can drill one specific finish', () => {
    const state = checkoutDrill.init({ ...base, source: { kind: 'fixed', score: 81 } });
    expect(state.current!.score).toBe(81);
  });

  it('quiz mode judges the route the player names', () => {
    let s = checkoutDrill.init({ ...base, style: 'quiz', source: { kind: 'fixed', score: 81 } });
    s = checkoutDrill.apply(s, { type: 'answer', route: ['T15', 'D18'] });
    expect(s.history[0]).toMatchObject({ score: 81, outcome: 'legal', recommended: ['T19', 'D12'] });
    expect(s.history[0]!.rank).toBeGreaterThan(1);
  });

  it('board mode re-plans after each dart and records the checkout', () => {
    let s = checkoutDrill.init({ ...base, source: { kind: 'fixed', score: 81 } });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'S19' });
    expect(s.current).toMatchObject({ remaining: 62, dartsLeft: 2 });
    expect(checkoutDrill.plan(s)).toEqual(['T10', 'D16']);
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'T10' });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'D16' });
    expect(s.history[0]).toMatchObject({ score: 81, outcome: 'checked-out', thrown: ['S19', 'T10', 'D16'] });
  });

  it('undo takes back the last dart (sessions are event-sourced)', () => {
    const cfg: CheckoutDrillConfig = { ...base, source: { kind: 'fixed', score: 81 } };
    const events: DrillEvent[] = [{ type: 'dart', hit: 'S19' }, { type: 'dart', hit: 'S10' }, { type: 'undo' }];
    expect(replay(checkoutDrill, cfg, events).current).toMatchObject({ remaining: 62, dartsLeft: 2 });
  });

  it('summarises a session', () => {
    let s = checkoutDrill.init({ ...base, rounds: 2, source: { kind: 'fixed', score: 40 } });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'D20' });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'S20' });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'S10' });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'Miss' });
    expect(checkoutDrill.isFinished(s)).toBe(true);
    expect(checkoutDrill.summary(s)).toMatchObject({ rounds: 2, successes: 1, successRate: 0.5 });
  });

  it('saves sessions and lists them as history', async () => {
    const repo = new MemorySessionRepository();
    await repo.save({ id: 'a', modeId: 'checkout-drill', config: base, events: [], createdAt: 1, updatedAt: 1, finished: false, summary: null });
    await repo.save({ id: 'b', modeId: 'checkout-drill', config: base, events: [], createdAt: 2, updatedAt: 2, finished: true, summary: null });
    expect((await repo.list()).map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('lists the checkout trainer as an available mode (and planned modes with their phase)', () => {
    expect(MODE_REGISTRY.find((m) => m.id === 'checkout-drill')?.status).toBe('available');
    // Phase 5 made X01 available; anything still planned must say when it arrives.
    expect(MODE_REGISTRY.filter((m) => m.status === 'planned').every((m) => m.phase > 1)).toBe(true);
  });
});

describe('Phase 1 – later additions: 6- and 9-dart finishes, any number of rounds', () => {
  const throwAll = (c: CheckoutDrillConfig, hits: string[]) => replay(checkoutDrill, c, hits.map((hit): DrillEvent => ({ type: 'dart', hit })));

  it('finishes within 6 or 9 darts: next visit from what is left, after a bust from the visit start', () => {
    const six: CheckoutDrillConfig = { ...base, visits: 2, rounds: 3, source: { kind: 'fixed', score: 200 } };
    let s = throwAll(six, ['T20', 'T20', 'T20']);
    expect(s.current).toMatchObject({ remaining: 20, visit: 2, visitStart: 20, dartsLeft: 3 });
    expect(checkoutDrill.plan(s)).toEqual(['D10']);
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'D10' });
    expect(s.history[0]).toMatchObject({ outcome: 'checked-out', visits: 2 });
    expect(s.history[0]!.thrown).toHaveLength(4);
    // Bust in the first visit: the second starts again from 100.
    const bust = throwAll({ ...six, source: { kind: 'fixed', score: 100 } }, ['T20', 'T20']);
    expect(bust.current).toMatchObject({ remaining: 100, visit: 2 });
    // Six darts without a checkout end the round.
    const miss = throwAll({ ...six, source: { kind: 'fixed', score: 300 } }, ['S1', 'S1', 'S1', 'S1', 'S1', 'S1']);
    expect(miss.history[0]).toMatchObject({ outcome: 'not-finished', leave: 294, visits: 2 });
    // Above 170 the plan sets up the next visit.
    expect(checkoutDrill.plan(checkoutDrill.init({ ...six, source: { kind: 'fixed', score: 300 } }))).toHaveLength(3);
  });

  it('only asks for scores that can be finished in that many darts; the quiz stays one visit', () => {
    expect(finishableWithin(350, 2)).toBe(true);
    expect(finishableWithin(349, 2)).toBe(false); // 180 leaves 169, nothing else scores enough
    expect(finishableWithin(501, 3)).toBe(true);
    let state = checkoutDrill.init({ ...base, visits: 2, rounds: 40, style: 'board', source: { kind: 'random', min: 300, max: 350, excludeBogeys: true } });
    for (let i = 0; i < 40 && state.current; i++) {
      expect(finishableWithin(state.current.score, 2)).toBe(true);
      state = checkoutDrill.apply(state, { type: 'skip' });
    }
    expect(visitsPerFinish({ ...base, style: 'quiz', visits: 3 })).toBe(1);
    // 6-dart sessions don't count towards one-visit stats per finish.
    const six = { config: { ...base, visits: 2 as const, source: { kind: 'fixed' as const, score: 100 } }, events: [{ type: 'dart' as const, hit: 'S1' }, { type: 'skip' as const }] };
    expect(finishStats([six])).toEqual({});
  });

  it('plays any number of rounds', () => {
    let state = checkoutDrill.init({ ...base, style: 'quiz', rounds: 7 });
    let n = 0;
    while (state.current) { state = checkoutDrill.apply(state, { type: 'skip' }); n++; }
    expect(n).toBe(7);
  });
});

describe('Phase 1 – later additions: partial credit, set-up darts', () => {
  const credit = (score: number, route: string) => routeCredit(judgeRoute(parseSegments(route)!, score, 3));

  it('a nearly-as-good route earns most of the point, a bad one little, an impossible one nothing', () => {
    expect(credit(100, 'T20 D20')).toBe(1);
    expect(credit(82, 'T20 D11')).toBeGreaterThan(0.75); // a worse double, same darts
    expect(credit(40, 'S20 D10')).toBeGreaterThan(0.3); // one dart more than D20
    expect(credit(40, 'S20 D10')).toBeLessThan(0.6);
    expect(credit(40, 'S10 S10 D10')).toBeLessThan(credit(40, 'S20 D10'));
    expect(routeCredit(judgeRoute(parseSegments('T20 D10')!, 40, 3))).toBe(0); // doesn't check out 40
  });

  it('the quiz success rate counts that credit (second best is not 0%)', () => {
    let s = checkoutDrill.init({ ...base, style: 'quiz', source: { kind: 'fixed', score: 82 }, rounds: 2 });
    const best = formatRoute(bestRoute(82, 3)!).split(' ');
    s = checkoutDrill.apply(s, { type: 'answer', route: best });
    s = checkoutDrill.apply(s, { type: 'answer', route: ['T20', 'D11'] });
    expect(s.history[1]!.outcome).toBe('legal');
    expect(s.history[1]!.credit).toBeGreaterThan(0.75);
    const sum = checkoutDrill.summary(s);
    expect(sum.successes).toBe(1); // best route named once
    expect(sum.successRate).toBeGreaterThan(0.85);
    // Finish stats (weakest first) use the same credit.
    expect(finishStats([{ config: s.config, events: [{ type: 'answer', route: best }, { type: 'answer', route: ['T20', 'D11'] }] as DrillEvent[] }])[82]!.successes).toBeCloseTo(1 + s.history[1]!.credit!, 5);
  });

  it('the bull is a poor set-up dart: 82 goes T14 D20, not Bull D16', () => {
    expect(formatRoute(bestRoute(82, 3)!)).toBe('T14 D20');
    // Finishing on the bull is unaffected.
    expect(formatRoute(bestRoute(50, 1)!)).toBe('Bull');
    expect(formatRoute(bestRoute(100, 3)!)).toBe('T20 D20');
  });
});
