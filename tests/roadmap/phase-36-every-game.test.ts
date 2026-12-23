/** Phase 36 – every game counts: one source of your visits for all analyses, and your own aim in every board mode. */
import { describe, expect, it } from 'vitest';
import { checkoutSolver, gaussianModel, finishPool } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, aimedDartsOf, boardFinishStats, checkoutDrill, comparePeriods, computeInsights, finishDuel, finishMap,
  finishWeakness, mapPracticeWeights, oneTwentyOne, scoring, setupDrill, trainingPlan, doublesReport, visitBreakdown, weakestFinishes, weakestOnlyWeights, weeklyTrends, x01, yourVisits,
  type DatedSession, type FinishStat,
} from '@dft/modes';

const model = gaussianModel(17);
const DAY = Date.UTC(2026, 11, 23, 12);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
let n = 0;
const session = (modeId: string, config: unknown, events: unknown[], o: Partial<DatedSession> = {}): DatedSession =>
  ({ id: `s${n++}`, modeId, config, events, createdAt: DAY, updatedAt: DAY, finished: true, ...o });
const darts = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit }));
const bot = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit, bot: true }));

const drill40 = (...hits: string[]) => session(checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, seed: 1, style: 'board', rounds: 50, source: { kind: 'fixed', score: 40 } }, darts(...hits));
const x01At = (o: object, events: unknown[], more: Partial<DatedSession> = {}) => session(x01.id, { ...DEFAULT_X01_CONFIG, hints: false, ...o }, events, more);
const ladder = (...hits: string[]) => session(oneTwentyOne.id, { ...oneTwentyOne.defaultConfig, start: 61, visits: 3 }, darts(...hits));
const duel = (events: unknown[]) => session(finishDuel.id, { ...finishDuel.defaultConfig, min: 40, max: 40, seed: 7 }, events);

describe('Phase 36 – one source of your visits', () => {
  it('reads the visits of the trainer, X01, 121, the duel and the scoring trainer the same way', () => {
    expect(yourVisits(drill40('S20', 'D10', 'Miss', 'Miss', 'Miss'))).toMatchObject([
      { source: 'trainer', start: 40, checkedOut: true, rule: 'double' }, { source: 'trainer', start: 40, checkedOut: false },
    ]);
    expect(yourVisits(x01At({ startScore: 301 }, darts('T20', 'T20', 'S1', 'T20', 'T20', 'S20')))).toMatchObject([
      { source: 'x01', start: 301, points: 121, checkedOut: false }, { source: 'x01', start: 180, points: 140, checkedOut: false },
    ]);
    expect(yourVisits(ladder('S1', 'S20', 'D20'))).toMatchObject([{ source: 'ladder', start: 61, checkedOut: true }]);
    expect(yourVisits(duel([...darts('Miss', 'Miss', 'Miss'), ...bot('Miss', 'Miss', 'Miss'), ...darts('D20')]))).toMatchObject([
      { source: 'duel', start: 40, checkedOut: false }, { source: 'duel', start: 40, checkedOut: true },
    ]);
    expect(yourVisits(session(scoring.id, { aim: 'T20', rounds: 10 }, darts('T20', 'S20', 'S5').map((d) => ({ ...d, aim: 'T20' }))))).toMatchObject([{ source: 'scoring', points: 85 }]);
  });

  it('takes your seat only, and leaves out unfinished visits, simulated darts, quizzes and 6- and 9-dart finishes', () => {
    const two = darts('T20', 'T20', 'T20', 'S1', 'S1', 'S1');
    expect(yourVisits(x01At({ players: ['A', 'B'] }, two, { seat: 1 }))).toMatchObject([{ start: 501, points: 3 }]);
    expect(yourVisits(x01At({}, darts('T20')))).toEqual([]);
    const cfg = { ...DEFAULT_DRILL_CONFIG, seed: 1, rounds: 5, source: { kind: 'fixed', score: 40 } };
    expect(yourVisits(session(checkoutDrill.id, { ...cfg, style: 'quiz' }, [{ type: 'answer', route: ['D20'] }]))).toEqual([]);
    expect(yourVisits(session(checkoutDrill.id, { ...cfg, style: 'sim', throwSigma: 17 }, [{ type: 'dart', hit: 'D20', aim: 'D20' }]))).toEqual([]);
    expect(yourVisits(session(checkoutDrill.id, { ...cfg, style: 'board', visits: 2 }, darts('D20')))).toEqual([]);
  });
});

describe('Phase 36 – finishing counts from every game', () => {
  const games = () => [
    drill40('D20', 'Miss', 'Miss', 'Miss'),
    x01At({ startScore: 40 }, darts('Miss', 'Miss', 'Miss', 'D20')),
    ladder('S1', 'S20', 'D20'),
    duel([...darts('Miss', 'Miss', 'Miss'), ...bot('Miss', 'Miss', 'Miss'), ...darts('D20')]),
  ];

  it('Insights and the finish map count the same visits', () => {
    const map = finishMap(games(), model);
    const inMap = map.reduce((s, c) => s + c.board.visits, 0);
    const ins = computeInsights(games(), { sigma: 17 }).finishing.ranges;
    expect(inMap).toBe(7);
    expect(ins.reduce((s, r) => s + r.visits, 0)).toBe(7);
    expect(ins.reduce((s, r) => s + r.checkouts, 0)).toBe(map.reduce((s, c) => s + c.board.checkouts, 0));
  });

  it('your finishes count every game, each with what your scatter predicts under its own out rule', () => {
    const stats = boardFinishStats([...games(), x01At({ startScore: 40, outRule: 'straight' }, darts('S20', 'S20'))], model);
    expect(stats[40]).toMatchObject({ attempts: 7, successes: 4 });
    const p = checkoutSolver(model, 'double').pFinish(40, 3), easy = checkoutSolver(model, 'straight').pFinish(40, 3);
    expect(stats[40]!.expected).toBeCloseTo((6 * p + easy) / 7, 6);
    expect(stats[61]).toMatchObject({ attempts: 1, successes: 1 });
  });

  it('a high finish nobody makes is not a weakness; one you should make is', () => {
    const stat = (score: number, attempts: number, successes: number): FinishStat =>
      ({ score, attempts, successes, rate: successes / attempts, expected: checkoutSolver(model, 'double').pFinish(score, 3), quiz: { attempts: 0, successes: 0 }, board: { attempts, successes } });
    const stats = { 170: stat(170, 20, 0), 40: stat(40, 10, 1), 32: stat(32, 10, 6) };
    expect(weakestFinishes(stats)[0]!.score).toBe(40);
    expect(finishWeakness(stats[170])).toBeLessThan(0.1);
    expect(weakestFinishes(stats).map((s) => s.score)).not.toContain(32); // better than predicted
    const w = weakestOnlyWeights(stats, finishPool({ min: 2, max: 170 }), 1);
    expect(Object.entries(w).filter(([, v]) => v > 0).map(([k]) => k)).toEqual(['40']);
  });

  it('the finish map practises the same weaknesses', () => {
    const cells = finishMap([x01At({ startScore: 170 }, Array.from({ length: 30 }, () => [...darts('Miss', 'Miss', 'Miss')]).flat()), x01At({ startScore: 40 }, Array.from({ length: 10 }, () => darts('Miss', 'Miss', 'Miss')).flat())], model);
    const w = mapPracticeWeights(cells, 2, 170, 'board');
    expect(w[40]!).toBeGreaterThan(4 * w[170]!);
  });

  it('the plan names finishes from your games and says what they are measured against', () => {
    const lost = x01At({ startScore: 40 }, Array.from({ length: 8 }, () => darts('Miss', 'Miss', 'Miss')).flat());
    const p = trainingPlan({ doubles: doublesReport([], model), finishes: boardFinishStats([lost], model), ladderHighs: [], date: '2026-12-23' });
    const f = p.items.find((i) => i.id === 'finishing')!;
    expect(f.title).toMatch(/weakest finishes/);
    expect(f.why).toMatch(/40.*your scatter/);
  });
});

describe('Phase 36 – scoring in X01 has its own line', () => {
  const visits = (k: number, total: number) => x01At({ startScore: 1001 }, Array.from({ length: k }, () => ({ type: 'visit', total })));
  const trainer = () => session(scoring.id, { aim: 'T20', rounds: 10 }, Array.from({ length: 10 }, () => darts('S20', 'S20', 'S20').map((d) => ({ ...d, aim: 'T20' }))).flat());

  it('trends: X01 visits above 170 are plotted beside the scoring trainer, which stays as it was', () => {
    const o = { today: '2026-12-23', dayOf, model, weeks: 1 };
    const alone = weeklyTrends([trainer()], o)[0]!;
    const both = weeklyTrends([trainer(), visits(10, 45)], o)[0]!;
    expect(both.scoring).toEqual(alone.scoring);
    expect(alone.x01Scoring).toBeNull();
    expect(both.x01Scoring).toEqual({ average: 45, darts: 30 });
    // 171 is a scoring visit, 170 isn't: it stands on a finish.
    expect(weeklyTrends([x01At({ startScore: 171 }, [{ type: 'visit', total: 1 }, { type: 'visit', total: 60 }])], o)[0]!.x01Scoring).toEqual({ average: null, darts: 3 });
  });

  it('leaves out visits in which you were still getting in', () => {
    const s = x01At({ startScore: 301, inRule: 'double' }, darts('S20', 'S20', 'S20', 'D20', 'T20', 'T20', 'T20', 'T20', 'T20'));
    expect(yourVisits(s).map((v) => v.gettingIn)).toEqual([true, true, false]);
  });

  it('compare and the visits page get X01 rows of their own', () => {
    const before = { from: '2026-12-01', to: '2026-12-10' }, after = { from: '2026-12-20', to: '2026-12-23' };
    const old = { ...visits(12, 41), createdAt: Date.UTC(2026, 11, 5) };
    const rows = comparePeriods([old, visits(12, 60)], { before, after, dayOf, model });
    expect(rows.map((r) => r.key)).toEqual(['scoring', 'x01', 'doubles', 'checkout', 'scatter']);
    expect(rows[1]).toMatchObject({ before: { value: 41, n: 12 }, after: { value: 60, n: 12 }, change: 19, verdict: 'better' });
    expect(rows[0]).toMatchObject({ verdict: 'few', before: { n: 0 } });
    const b = visitBreakdown([trainer(), visits(4, 60)], { model, dayOf });
    expect(b.visits).toMatchObject({ n: 10, mean: 60 });
    expect(b.x01Visits).toMatchObject({ n: 4, mean: 60 });
    expect(visitBreakdown([trainer()], { model, dayOf }).x01Visits).toBeNull();
  });
});

describe('Phase 36 – the aim you set is the aim that counts', () => {
  it('in the trainer, 121, the duel and the set-up trainer', () => {
    const own = [{ type: 'dart', hit: 'S5', aim: 'T19', ownAim: true }];
    for (const s of [
      session(checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, seed: 1, style: 'board', rounds: 5, source: { kind: 'fixed', score: 121 } }, own),
      session(oneTwentyOne.id, oneTwentyOne.defaultConfig, own),
      session(finishDuel.id, { ...finishDuel.defaultConfig, min: 121, max: 121, seed: 7 }, own),
      session(setupDrill.id, { ...DEFAULT_SETUP_CONFIG, seed: 1, style: 'board' }, own),
    ]) expect(aimedDartsOf(s).map((d) => d.aim.number)).toEqual([19]);
  });
});
