/** Phase 41 – achievements: counters for treble/bull combinations, high finishes, 9 to 18 darters and double/double finishes. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, achievements, cricket, finishDuel, oneTwentyOne, scoring, type StoredSession } from '@dft/modes';

const d = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit }));
const s = (modeId: string, config: object, events: object[], o: object = {}) => ({ modeId, config, events, createdAt: 1, finished: false, ...o }) as unknown as StoredSession;
const game = (config: object, events: object[], o: object = {}) => s('x01', { ...DEFAULT_X01_CONFIG, ...config }, events, o);
const T180 = ['T20', 'T20', 'T20'];
const combo = (rows: StoredSession[], ...darts: string[]) => achievements(rows).combos.find((c) => c.darts.join() === darts.join())!;
const hit = (rows: StoredSession[], o = {}) => achievements(rows, o).combos.filter((c) => c.count).map((c) => [c.darts.join(' '), c.count]);

describe('Phase 41 – combinations', () => {
  it('all 56 of T20 to T16 and the inner bull, from 180 down', () => {
    const { combos } = achievements([]);
    expect(combos).toHaveLength(56);
    expect(new Set(combos.map((c) => c.darts.join())).size).toBe(56);
    expect(combos[0]).toEqual({ darts: T180, points: 180, count: 0 });
    expect(combos.every((c, i) => !i || c.points <= combos[i - 1]!.points)).toBe(true);
  });
  it('counts whole visits in any order, and nothing else', () => {
    const rows = [game({}, d('T19', 'T20', 'Bull', 'T20', 'Bull', 'T19', 'T20', 'T20'))];
    expect(combo(rows, 'T20', 'T19', 'Bull').count).toBe(2); // the T20 T20 after them isn't a whole visit
    expect(hit([game({}, d('T20', 'T20', '25', 'T20', 'T20', 'T15'))])).toEqual([]);
  });
  it('from every game with visits at the board, Cricket and set-ups too', () => {
    const bot = { type: 'dart', hit: 'T20', bot: true };
    expect(hit([
      s(scoring.id, scoring.defaultConfig, d(...T180).map((e) => ({ ...e, aim: 'T20' }))),
      s(oneTwentyOne.id, { ...oneTwentyOne.defaultConfig, start: 301 }, d('T20', 'T20', 'T20', 'S1', 'T20', 'T20')),
      s(cricket.id, { players: ['You', 'C'], bots: { 1: 17 } }, [...d(...T180), bot, bot, bot]),
      s('setup-drill', { ...DEFAULT_SETUP_CONFIG, style: 'board', scores: [300], rounds: 1 }, d(...T180)),
      s('checkout-drill', { ...DEFAULT_DRILL_CONFIG, style: 'board', visits: 3, rounds: 1, source: { kind: 'fixed', score: 301 } }, d(...T180)),
    ])).toEqual([['T20 T20 T20', 5]]);
  });
  it('the visit that wins a Cricket game counts', () => {
    expect(hit([s(cricket.id, { players: ['You'] }, d('T20', 'T19', 'T18', '25', 'T15', 'S1', 'T17', 'T16', 'Bull'))])).toEqual([['T20 T19 T18', 1], ['T17 T16 Bull', 1]]);
  });
  it('never simulated darts, taken-back ones or an opponent\'s; your seat in a shared game', () => {
    expect(hit([s('checkout-drill', { ...DEFAULT_DRILL_CONFIG, style: 'sim', source: { kind: 'fixed', score: 170 } }, d('T20', 'T20', 'Bull').map((e) => ({ ...e, aim: 'T20' })))])).toEqual([]);
    expect(hit([game({}, [...d(...T180), { type: 'undo' }])])).toEqual([]);
    const shared = [...d('T20', 'T20', 'T19'), ...d(...T180)];
    expect(hit([game({ players: ['A', 'B'] }, shared)])).toEqual([['T20 T20 T19', 1]]);
    expect(hit([game({ players: ['A', 'B'] }, shared, { seat: 1 })])).toEqual([['T20 T20 T20', 1]]);
  });
  it('a total counts when only one set of darts makes it: 180, 177, 170', () => {
    const total = (n: number) => game({}, [{ type: 'visit', total: n }]);
    expect(hit([total(180), total(177), total(170)])).toEqual([['T20 T20 T20', 1], ['T20 T20 T19', 1], ['T20 T20 Bull', 1]]);
    expect(hit([total(174)])).toEqual([]); // T20 T20 T18 or T20 T19 T19
    expect(achievements([total(180), total(174), total(60)]).totals).toBe(2);
  });
});

describe('Phase 41 – finishes', () => {
  it('high finishes from 100: by score, in all and the highest', () => {
    const a = achievements([
      game({ startScore: 170 }, d('T20', 'T20', 'Bull')),
      game({ startScore: 100 }, d('T20', 'D20')),
      game({ startScore: 99 }, d('T19', 'S10', 'D16')),
      game({ startScore: 121 }, [{ type: 'visit', total: 121, darts: 3 }]),
      s(oneTwentyOne.id, { ...oneTwentyOne.defaultConfig, start: 121 }, d('S1', 'S10', 'S10', 'T20', 'D20')),
      s(finishDuel.id, { ...finishDuel.defaultConfig, min: 100, max: 100, target: 1 }, d('T20', 'D20')),
    ]);
    expect(a.high.filter((h) => h.count)).toEqual([{ score: 170, count: 1 }, { score: 121, count: 1 }, { score: 100, count: 3 }]);
    expect(a.highTotal).toBe(5);
    expect(a.highest).toBe(170);
    // Every finish you could collect with double out, no bogeys.
    expect(a.high).toHaveLength(64);
    expect(a.high.some((h) => h.score === 169)).toBe(false);
  });
  it('double/double: the last two darts of a checkout, the bull is a double', () => {
    const a = achievements([
      game({ startScore: 80 }, d('D20', 'D20')), game({ startScore: 80 }, d('D20', 'D20')),
      game({ startScore: 90 }, d('S10', 'D20', 'D20')),
      game({ startScore: 90 }, d('Bull', 'D20')),
      game({ startScore: 40 }, d('S20', 'D10')), game({ startScore: 80 }, d('D20', 'Miss', 'D20')),
      game({ startScore: 80 }, d('D20', 'S1', 'S1')),
    ]);
    expect(a.doubles).toEqual([{ darts: ['D20', 'D20'], count: 3 }, { darts: ['Bull', 'D20'], count: 1 }]);
    expect(a.doublesTotal).toBe(4);
  });
});

describe('Phase 41 – 9 to 18 darters', () => {
  const nine = d(...T180, ...T180, 'T20', 'T19', 'D12');
  const twelve = d(...T180, ...T180, 'Miss', 'Miss', 'Miss', 'T20', 'T19', 'D12');
  const count = (rows: StoredSession[]) => achievements(rows).legs.filter((l) => l.count).map((l) => [l.darts, l.count]);
  it('legs of 501, double out, by darts', () => {
    expect(achievements([]).legs.map((l) => l.darts)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(count([game({ legsToWinSet: 2 }, [...nine, ...twelve])])).toEqual([[9, 1], [12, 1]]);
    expect(achievements([game({}, twelve)]).bestLeg).toBe(12);
    expect(count([game({ startScore: 301 }, d(...T180, 'T20', 'T19', 'D2'))])).toEqual([]);
    expect(count([game({ outRule: 'master' }, nine)])).toEqual([]);
  });
  it('totals count with the darts of the checkout; only legs you won', () => {
    const v = (total: number, darts?: number) => ({ type: 'visit', total, ...(darts ? { darts } : {}) });
    expect(count([game({}, [v(180), v(180), v(101), v(40, 1)])])).toEqual([[10, 1]]);
    const lost = game({ players: ['A', 'B'] }, [v(26), v(180), v(26), v(180), v(26), v(141, 3)]);
    expect(count([lost])).toEqual([]);
    expect(count([{ ...lost, seat: 1 }])).toEqual([[9, 1]]);
  });
});

it('Phase 41 – only X01, when you want practice left out', () => {
  const rows = [game({}, d(...T180)), s(scoring.id, scoring.defaultConfig, d(...T180).map((e) => ({ ...e, aim: 'T20' })))];
  expect(hit(rows)).toEqual([['T20 T20 T20', 2]]);
  expect(hit(rows, { only: 'x01' })).toEqual([['T20 T20 T20', 1]]);
});
