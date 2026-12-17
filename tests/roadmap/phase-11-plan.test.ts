/** Phase 11 – your doubles, and a daily training plan built from your weak spots. */
import { describe, expect, it } from 'vitest';
import { gaussianModel } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, aroundTheClock, bobs27, computeInsights, doublesReport, finishStats, oneTwentyOne, trainingPlan,
  type CheckoutDrillConfig, type DoublesReport, type DrillEvent, type StoredSession,
} from '@dft/modes';

const model = gaussianModel(17);
const drill = (score: number, hits: string[]): StoredSession => ({
  modeId: 'checkout-drill',
  config: { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: 1, source: { kind: 'fixed', score } } satisfies CheckoutDrillConfig,
  events: hits.map((hit) => ({ type: 'dart', hit })) as DrillEvent[],
});
const ladder = (darts: [hit: string, aim: string][]): StoredSession => ({
  modeId: oneTwentyOne.id, config: oneTwentyOne.defaultConfig, events: darts.map(([hit, aim]) => ({ type: 'dart', hit, aim })),
});
/** `n` darts at a double, `hits` of them in. */
const atDouble = (d: string, n: number, hits: number): StoredSession =>
  ladder(Array.from({ length: n }, (_, i) => [i < hits ? d : `S${d.slice(1)}`, d] as [string, string]));

describe('Phase 11 – your doubles', () => {
  it('counts every dart aimed at a double, in every mode, and where the misses went', () => {
    const r = doublesReport([
      drill(40, ['S20', 'D10']), // D20: missed into the single; D10: hit
      { modeId: bobs27.id, config: bobs27.defaultConfig, events: [{ type: 'round', hits: 2 }] }, // D1: 3 darts, 2 in
      ladder([['Miss', 'D16'], ['D8', 'D16'], ['D16', 'D16'], ['25', 'Bull']]),
    ], model);
    const row = (d: string) => r.doubles.find((x) => x.double === d)!;
    expect(row('D20')).toMatchObject({ darts: 1, hits: 0, inside: 1, outside: 0, beside: 0 });
    expect(row('D10')).toMatchObject({ darts: 1, hits: 1 });
    expect(row('D1')).toMatchObject({ darts: 3, hits: 2 }); // Bob's 27 round entered as a hit count
    expect(row('D16')).toMatchObject({ darts: 3, hits: 1, outside: 1, beside: 1 }); // D8 is next to D16
    expect(row('Bull')).toMatchObject({ darts: 1, hits: 0, inside: 1 }); // the 25
    expect(row('D16').expected).toBeGreaterThan(0.02); // what a player with this scatter hits
    expect(row('D16').expected).toBeLessThan(0.5);
    expect(r.darts).toBe(9);
    expect(r.hits).toBe(4);
  });

  it('ranks the safest doubles by a rate that needs enough darts, not by a lucky few', () => {
    const r = doublesReport([atDouble('D16', 30, 15), atDouble('D20', 2, 2), atDouble('D10', 20, 1)], model);
    expect(r.safest[0]).toBe('D16'); // 15/30 beats 2/2
    expect(r.weakest[0]).toBe('D10');
    expect(r.safest).not.toContain('D20'); // too few darts to judge
    expect(r.safest).not.toContain('D10'); // below what a player with your scatter hits: never offered as safe
    expect(r.weakest).not.toContain('D16'); // better than expected
  });

  it('Insights use the same numbers for doubles', () => {
    const sessions = [atDouble('D16', 20, 9), { modeId: bobs27.id, config: bobs27.defaultConfig, events: [{ type: 'round', hits: 1 }] } as StoredSession];
    const ins = computeInsights(sessions.map((s, i) => ({ ...s, id: `s${i}`, createdAt: i })), { sigma: 17 });
    const rep = doublesReport(sessions, gaussianModel(17));
    for (const d of ['D16', 'D1']) {
      const t = ins.targets.find((x) => x.aim === d)!;
      const row = rep.doubles.find((x) => x.double === d)!;
      expect({ darts: t.darts, hits: t.hits }).toEqual({ darts: row.darts, hits: row.hits });
    }
  });
});

describe('Phase 11 – training plan', () => {
  const empty: DoublesReport = doublesReport([], model);

  it('without data: a warm-up, scoring, every double measured, a finishing drill and the 121 ladder', () => {
    const p = trainingPlan({ doubles: empty, finishes: {}, ladderHighs: [], date: '2026-12-18' });
    expect(p.items.map((i) => i.id)).toEqual(['warmup', 'scoring', 'doubles', 'finishing', 'ladder']);
    expect(p.items[0]!.start.modeId).toBe(aroundTheClock.id);
    expect(p.items[1]!.start).toMatchObject({ modeId: 'scoring', config: { aim: 'T20', rounds: 10 } }); // no scatter given: T20
    expect(p.items[2]!.start.modeId).toBe(bobs27.id); // measures all doubles
    expect(p.items[3]!.start).toMatchObject({ modeId: 'checkout-drill', config: { style: 'board' } });
    expect(p.items[4]!.start).toMatchObject({ modeId: oneTwentyOne.id });
    for (const i of p.items) expect(i.why.length).toBeGreaterThan(10);
  });

  it('with data: drills your weakest doubles, your weakest finishes, and the ladder just below your best', () => {
    const doubles = doublesReport([atDouble('D16', 30, 15), atDouble('D10', 20, 1), atDouble('D5', 20, 2)], model);
    const sessions = [
      { config: { ...DEFAULT_DRILL_CONFIG, style: 'quiz' as const, rounds: 3, source: { kind: 'fixed' as const, score: 61 } }, events: [{ type: 'answer', route: ['S20', 'D20'] }, { type: 'answer', route: ['S20', 'D20'] }] as DrillEvent[] },
      ...[62, 63, 64, 65, 66].map((score) => ({ config: { ...DEFAULT_DRILL_CONFIG, style: 'quiz' as const, rounds: 1, source: { kind: 'fixed' as const, score } }, events: [{ type: 'skip' }] as DrillEvent[] })),
    ];
    const p = trainingPlan({ doubles, finishes: finishStats(sessions), ladderHighs: [118, 131, 126], date: '2026-12-18' });
    const d = p.items.find((i) => i.id === 'doubles')!;
    expect(d.title).toMatch(/D10/);
    expect(d.title).toMatch(/D5/);
    // Around the Clock on just those doubles, three times round.
    expect(d.start).toEqual({ modeId: aroundTheClock.id, config: { ring: 'double', includeBull: false, targets: [10, 5, 10, 5, 10, 5] } });
    const f = p.items.find((i) => i.id === 'finishing')!;
    expect(f.why).toMatch(/61/); // the finish you keep missing
    const l = p.items.find((i) => i.id === 'ladder')!;
    expect((l.start.config as { start: number }).start).toBe(121); // best recent 131, minus 10
  });

  it('Around the Clock can play a chosen list of targets (the plan\'s weak doubles)', () => {
    const cfg = { ring: 'double' as const, includeBull: false, targets: [10, 5] };
    let s = aroundTheClock.init(cfg);
    expect(s.target).toBe(10);
    s = aroundTheClock.apply(s, { type: 'dart', hit: 'S10' });
    s = aroundTheClock.apply(s, { type: 'dart', hit: 'D10' });
    expect(s.target).toBe(5);
    s = aroundTheClock.apply(s, { type: 'dart', hit: 'D5' });
    expect(aroundTheClock.isFinished(s)).toBe(true);
    expect(s.perTarget).toEqual([{ target: 10, darts: 2 }, { target: 5, darts: 1 }]);
    // The bull in the list (25) needs the bull, not the 25.
    let b = aroundTheClock.init({ ring: 'double', includeBull: false, targets: [25, 10] });
    b = aroundTheClock.apply(b, { type: 'dart', hit: '25' });
    expect(b.target).toBe(25);
    b = aroundTheClock.apply(b, { type: 'dart', hit: 'Bull' });
    expect(b.target).toBe(10);
  });
});
