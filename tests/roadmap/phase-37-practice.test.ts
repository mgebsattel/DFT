/** Phase 37 – every analysis leads to practice: ready-made practices from finishes, targets, set-ups and finished games. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, aroundTheClock, bobs27, checkoutDrill, computeInsights, finishDuel, nextPractice, oneTwentyOne,
  practiseDuel, practiseFinishes, practiseSetups, practiseTargets, scoring, setupDrill, setupPool, x01,
  type CheckoutDrillConfig, type Practice,
} from '@dft/modes';

const strategy = { seed: 3, favouriteDoubles: [], outRule: 'double' as const };
/** The finishes a drill practice asks for. */
function asked(p: Practice | null, outRule: 'double' | 'master' = 'double'): number[] {
  if (p?.start.modeId !== 'checkout-drill') throw new Error('not a drill');
  let s = checkoutDrill.init({ ...strategy, outRule, ...p.start.config, rounds: 60 } as CheckoutDrillConfig);
  const seen = new Set<number>();
  while (s.current) { seen.add(s.current.score); s = checkoutDrill.apply(s, { type: 'skip' }); }
  return [...seen].sort((a, b) => a - b);
}
const darts = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit }));
const session = (modeId: string, config: unknown, events: unknown[]) => ({ modeId, config, events });

describe('Phase 37 – ready-made practice', () => {
  it('finishes: one is drilled alone, several come up in turn, and only those', () => {
    expect(practiseFinishes([81])).toMatchObject({ title: 'Practise 81', start: { config: { source: { kind: 'fixed', score: 81 }, style: 'board', dartsPerVisit: 3 } } });
    const p = practiseFinishes([40, 81, 61, 81]);
    expect(p!.title).toBe('Practise 40, 81 and 61');
    expect(asked(p)).toEqual([40, 61, 81]);
    expect(practiseFinishes([32, 36, 40, 50])!.title).toBe('Practise 4 finishes');
  });

  it('finishes: leaves out what the out rule or the darts can\'t finish; null when nothing is left', () => {
    expect(practiseFinishes([169, 163])).toBeNull();
    expect(asked(practiseFinishes([169, 40, 41]))).toEqual([40, 41]);
    expect(practiseFinishes([81], { darts: 1 })).toBeNull();
    expect(practiseFinishes([169], { visits: 3 })).not.toBeNull();
  });

  it('finishes: only those too when your settings say master out (159, 162 … can be finished then)', () => {
    expect(asked(practiseFinishes([81, 121, 170]), 'master')).toEqual([81, 121, 170]);
  });

  it('targets: doubles round and round, scoring trebles in the scoring trainer, the rest with Around the Clock', () => {
    expect(practiseTargets(['D10', 'D5'])!.start).toEqual({ modeId: 'around-the-clock', config: { ring: 'double', includeBull: false, targets: [10, 5, 10, 5, 10, 5] } });
    expect(practiseTargets(['Bull'])!.start).toMatchObject({ config: { ring: 'double', targets: [25, 25, 25, 25, 25] } });
    expect(practiseTargets(['T19'])!.start).toEqual({ modeId: 'scoring', config: { aim: 'T19', rounds: 10 } });
    expect(practiseTargets(['T11'])!.start).toMatchObject({ modeId: 'around-the-clock', config: { ring: 'treble', targets: [11, 11, 11] } });
    expect(practiseTargets(['S16'])!.start).toMatchObject({ config: { ring: 'any' } });
    expect(practiseTargets([])).toBeNull();
  });

  it('set-ups: exactly the scores asked for, or the usual range', () => {
    const p = practiseSetups([200, 169, 40]);
    if (p?.start.modeId !== 'setup-drill') throw new Error('not a set-up drill');
    expect(setupPool({ ...DEFAULT_SETUP_CONFIG, ...p.start.config })).toEqual([169, 200]);
    expect(practiseSetups([40])).toBeNull();
    expect(practiseSetups()!.start).toMatchObject({ config: { min: 171, max: 300, includeBogeys: true } });
  });

  it('a duel on one finish or a range', () => {
    expect(practiseDuel(81, 81)!.start).toMatchObject({ modeId: 'finish-duel', config: { min: 81, max: 81 } });
    expect(practiseDuel(162, 163)).toBeNull();
  });
});

describe('Phase 37 – what to practise after a session', () => {
  const drill = (o: object, events: unknown[]) => session(checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, seed: 1, rounds: 2, ...o }, events);
  const both = { source: { kind: 'random', min: 60, max: 61, excludeBogeys: true } };

  it('checkout trainer: the finishes you missed, the way you played them', () => {
    const p = nextPractice(drill({ ...both, style: 'board' }, darts('Miss', 'Miss', 'Miss', 'Miss', 'Miss', 'Miss')));
    expect(asked(p).every((n) => n === 60 || n === 61)).toBe(true);
    expect(p!.start).toMatchObject({ config: { style: 'board', outRule: 'double' } });
    expect(nextPractice(drill({ ...both, style: 'quiz' }, [{ type: 'answer', route: ['S1'] }, { type: 'answer', route: ['S1'] }]))!.start).toMatchObject({ config: { style: 'quiz' } });
    // One finish over and over: "Train again" already does that.
    expect(nextPractice(drill({ source: { kind: 'fixed', score: 40 }, style: 'board' }, darts('Miss', 'Miss', 'Miss')))).toBeNull();
  });

  it('121 and the duel: the targets you didn\'t make; 121 with as many visits', () => {
    const miss9 = Array.from({ length: 9 }, () => 'Miss');
    const p = nextPractice(session(oneTwentyOne.id, { ...oneTwentyOne.defaultConfig, start: 121, visits: 3, rounds: 1 }, darts(...miss9)));
    expect(p!.start).toMatchObject({ config: { source: { score: 121 }, visits: 3 } });
    const bot = { type: 'dart', hit: 'D20', bot: true };
    const d = nextPractice(session(finishDuel.id, { ...finishDuel.defaultConfig, min: 40, max: 40, target: 1, seed: 7 }, [...darts('Miss', 'Miss', 'Miss'), bot]));
    expect(d!.start).toMatchObject({ config: { source: { score: 40 } } });
  });

  it('X01: your missed visits on a finish up to 100, not the computer\'s and not the long shots', () => {
    const m = ['Miss', 'Miss', 'Miss'];
    const s = session(x01.id, { ...DEFAULT_X01_CONFIG, startScore: 170, players: ['You', 'B'] }, darts(...m, ...m, 'T20', 'T20', 'S10', 'S10', 'S1', 'S1', ...m, ...m, 'D20'));
    expect(nextPractice(s)!.start).toMatchObject({ config: { source: { kind: 'fixed', score: 40 } } });
  });

  it('Around the Clock: your slowest targets; Bob\'s 27: the doubles you never hit; set-ups: the starts you wasted', () => {
    const atc = session(aroundTheClock.id, { ring: 'double', includeBull: false, targets: [1, 2] }, darts('D1', 'Miss', 'Miss', 'Miss', 'Miss', 'D2'));
    expect(nextPractice(atc)!.start).toMatchObject({ config: { ring: 'double', targets: [2, 2, 2, 2, 2] } });
    const bobs = session(bobs27.id, bobs27.defaultConfig, [{ type: 'round', hits: 1 }, { type: 'round', hits: 0 }, { type: 'round', hits: 0 }]);
    expect(nextPractice(bobs)!.start).toMatchObject({ config: { ring: 'double', targets: [2, 3, 2, 3, 2, 3] } });
    const su = session(setupDrill.id, { ...DEFAULT_SETUP_CONFIG, min: 200, max: 200, includeBogeys: false, rounds: 1 }, [{ type: 'answer', aims: ['S1', 'S1', 'S1'] }]);
    expect(nextPractice(su)!.start).toMatchObject({ modeId: 'setup-drill', config: { scores: [200], style: 'quiz' } });
  });

  it('nothing missed, or nothing to aim at: no suggestion', () => {
    expect(nextPractice(session(scoring.id, scoring.defaultConfig, []))).toBeNull();
    expect(nextPractice(session(x01.id, { ...DEFAULT_X01_CONFIG, startScore: 40 }, darts('D20')))).toBeNull();
    expect(nextPractice(session('something-else', {}, []))).toBeNull();
  });
});

describe('Phase 37 – Insights suggestions start the right practice', () => {
  const at = (aim: string, n: number, hits: number) =>
    session(scoring.id, { aim, rounds: null }, Array.from({ length: n }, (_, i) => ({ type: 'dart', aim, hit: i < hits ? aim : 'Miss' })));
  const run = (s: object[]) => computeInsights(s.map((x, i) => ({ ...x, id: `i${i}`, createdAt: 1 })) as never, { sigma: 17 }).suggestions;

  it('a weak double is drilled itself, not a random finish', () => {
    const s = run([at('D10', 60, 1)]).find((x) => /D10/.test(x.text))!;
    expect(s.practice!.start).toMatchObject({ modeId: 'around-the-clock', config: { targets: [10, 10, 10, 10, 10] } });
  });

  it('costly quiz routes: the finishes they cost you, as a quiz', () => {
    const quiz = session(checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, style: 'quiz', seed: 1, rounds: 3, source: { kind: 'fixed', score: 40 } }, Array.from({ length: 3 }, () => ({ type: 'answer', route: ['S1', 'S1', 'S1'] })));
    const s = run([quiz]).find((x) => /routes/.test(x.text))!;
    expect(s.practice!.start).toMatchObject({ config: { style: 'quiz', source: { score: 40 } } });
  });

  it('every suggestion has a practice or a page', () => {
    for (const s of run([at('D10', 60, 1), at('T20', 60, 0)])) expect(!!s.practice || !!s.route).toBe(true);
  });
});
