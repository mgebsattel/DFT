/** Phase 35 – finish duel: you and the computer race to check out the same finish. */
import { describe, expect, it } from 'vitest';
import { gaussianModel } from '@dft/core';
import {
  MODE_REGISTRY, duelBotDart, effectiveEvents, finishDuel, finishMap, isReadableSession, replay, sessionMetrics, thrownDarts, trainingDays, undoCount,
  type FinishDuelConfig, type FinishDuelEvent, type FinishDuelState,
} from '@dft/modes';

const cfg = (p: Partial<FinishDuelConfig> = {}): FinishDuelConfig => ({ ...finishDuel.defaultConfig, seed: 7, ...p });
/** A duel where every finish is 40. */
const forty = (p: Partial<FinishDuelConfig> = {}) => cfg({ min: 40, max: 40, ...p });
const you = (...hits: string[]): FinishDuelEvent[] => hits.map((hit) => ({ type: 'dart', hit, aim: 'D20' }));
const bot = (...hits: string[]): FinishDuelEvent[] => hits.map((hit) => ({ type: 'dart', hit, bot: true }));
const MISS = ['Miss', 'Miss', 'Miss'];

/** Plays the duel out: `yours` picks your dart, the computer throws its own. */
function play(c: FinishDuelConfig, yours: (s: FinishDuelState) => string): { events: FinishDuelEvent[]; state: FinishDuelState } {
  const events: FinishDuelEvent[] = [];
  let state = finishDuel.init(c);
  for (let i = 0; i < 3000 && !finishDuel.isFinished(state); i++) {
    const hit = duelBotDart(state);
    const e: FinishDuelEvent = hit ? { type: 'dart', hit, bot: true } : { type: 'dart', hit: yours(state) };
    events.push(e);
    state = finishDuel.apply(state, e);
  }
  return { events, state };
}

describe('Phase 35 – the race', () => {
  it('is a finishing mode on the Play page', () => {
    expect(MODE_REGISTRY.find((m) => m.id === finishDuel.id)).toMatchObject({ name: 'Finish duel', status: 'available', phase: 35 });
  });

  it('both start on the same finish and take turns of three darts', () => {
    let s = finishDuel.init(forty());
    expect(s.current).toMatchObject({ finish: 40, player: 0, remaining: [40, 40], dartsLeft: 3 });
    s = replay(finishDuel, forty(), you('Miss', 'S20'));
    expect(s.current).toMatchObject({ player: 0, remaining: [20, 40], dartsLeft: 1 });
    s = replay(finishDuel, forty(), you('Miss', 'S20', 'Miss'));
    expect(s.current).toMatchObject({ player: 1, remaining: [20, 40], dartsLeft: 3 });
    s = replay(finishDuel, forty(), [...you('Miss', 'S20', 'Miss'), ...bot(...MISS)]);
    expect(s.current).toMatchObject({ player: 0, remaining: [20, 40], visitStart: 20 });
  });

  it('a bust ends the visit and puts back the score it started on', () => {
    const s = replay(finishDuel, forty(), you('S20', 'T20'));
    expect(s.current).toMatchObject({ player: 1, remaining: [40, 40], dartsLeft: 3 });
    expect(s.visits.at(-1)).toMatchObject({ player: 0, result: 'bust', start: 40 });
  });

  it('the first to check out wins the round, and the other one starts the next', () => {
    let s = replay(finishDuel, forty(), you('D20'));
    expect(s.score).toEqual([1, 0]);
    expect(s.history[0]).toMatchObject({ finish: 40, first: 0, winner: 0, darts: [1, 0], out: 40 });
    expect(s.current).toMatchObject({ player: 1, first: 1, remaining: [40, 40] });
    s = replay(finishDuel, forty(), [...you('D20'), ...bot(...MISS), ...you(...MISS), ...bot('S20', 'D10')]);
    expect(s.score).toEqual([1, 1]);
    expect(s.history[1]).toMatchObject({ first: 1, winner: 1, darts: [3, 5] });
    expect(s.current).toMatchObject({ player: 0, first: 0 });
  });

  it('the computer may throw first', () => {
    expect(finishDuel.init(forty({ firstThrow: 1 })).current).toMatchObject({ player: 1, first: 1 });
  });

  it('ends when one side has the rounds needed, or when you stop', () => {
    const c = forty({ target: 2 });
    const s = replay(finishDuel, c, [...you('D20'), ...bot(...MISS), ...you('D20'), ...you('D20')]);
    expect(s).toMatchObject({ winner: 0, current: null, score: [2, 0] });
    expect(finishDuel.isFinished(s)).toBe(true);
    expect(finishDuel.summary(s)).toMatchObject({ rounds: 2, successes: 2, successRate: 1, score: [2, 0], winner: 0, highest: 40, dartsPerCheckout: 1 });
    const stopped = replay(finishDuel, c, [...you('D20'), { type: 'end' }]);
    expect(stopped).toMatchObject({ winner: null, current: null });
    expect(finishDuel.isFinished(stopped)).toBe(true);
  });

  it('ignores a dart from the side whose turn it is not', () => {
    expect(replay(finishDuel, forty(), bot('D20')).score).toEqual([0, 0]);
    expect(replay(finishDuel, forty({ firstThrow: 1 }), you('D20')).score).toEqual([0, 0]);
  });
});

describe('Phase 35 – finishes and the computer', () => {
  it('draws finishes from the range, none without a checkout, never the same twice running', () => {
    const { state } = play(cfg({ min: 158, max: 170, target: 10, opponent: { name: 'Pro', sigma: 7 } }), () => 'Miss');
    const f = state.history.map((r) => r.finish);
    expect(f.length).toBeGreaterThanOrEqual(10);
    expect(f.every((n) => [158, 160, 161, 164, 167, 170].includes(n))).toBe(true);
    expect(f.every((n, i) => i === 0 || n !== f[i - 1])).toBe(true);
    expect(new Set(f).size).toBeGreaterThan(2);
  });

  it('a range without any finish is refused', () => {
    expect(() => finishDuel.init(cfg({ min: 162, max: 163 }))).toThrow(RangeError);
  });

  it('the same seed gives the same duel, another seed another one', () => {
    const c = cfg({ target: 5 });
    expect(play(c, () => 'Miss').events).toEqual(play(c, () => 'Miss').events);
    expect(play({ ...c, seed: 8 }, () => 'Miss').events).not.toEqual(play(c, () => 'Miss').events);
  });

  it('undo cannot re-roll the computer, and its visits differ from each other', () => {
    const c = cfg({ min: 170, max: 170, opponent: { name: 'Beginner', sigma: 28 }, target: 1 });
    const { events } = play(c, () => 'Miss');
    const darts = events.filter((e) => e.type === 'dart' && e.bot).map((e) => (e as { hit: string }).hit);
    expect(new Set([darts.slice(0, 3).join(), darts.slice(3, 6).join(), darts.slice(6, 9).join()]).size).toBeGreaterThan(1);
    const after3 = replay(finishDuel, c, events.slice(0, 3));
    const again = replay(finishDuel, c, [...events.slice(0, 5), { type: 'undo' }, { type: 'undo' }]);
    expect(duelBotDart(again)).toBe(duelBotDart(after3));
    expect(duelBotDart(finishDuel.init(c))).toBeNull(); // your turn
  });

  it('a better computer wins more often', () => {
    // Your side: the same club player every time, thrown by a computer of its own.
    const wins = (sigma: number) => {
      let n = 0;
      for (let seed = 1; seed <= 25; seed++) {
        const c = cfg({ seed, target: 1, min: 61, max: 100, opponent: { name: 'x', sigma }, firstThrow: (seed % 2) as 0 | 1 });
        const mirror = (s: FinishDuelState) => duelBotDart({ ...s, config: { ...c, seed: seed + 1000, opponent: { name: 'y', sigma: 17 } }, current: { ...s.current!, player: 1, remaining: [s.current!.remaining[1], s.current!.remaining[0]], darts: [s.current!.darts[1], s.current!.darts[0]] } })!;
        if (play(c, mirror).state.winner === 1) n++;
      }
      return n;
    };
    expect(wins(7)).toBeGreaterThan(wins(28) + 5);
  });

  it('plans your next dart: the best route, or a set-up when there is no finish this visit', () => {
    expect(finishDuel.plan(finishDuel.init(forty()))).toEqual(['D20']);
    const s = replay(finishDuel, cfg({ min: 170, max: 170 }), you('S1'));
    expect(finishDuel.plan(s)!.length).toBeGreaterThan(0);
    expect(finishDuel.explainCurrent(s)).toBeNull();
    expect(finishDuel.plan(replay(finishDuel, forty(), you(...MISS)))).toBeNull(); // the computer's turn
  });
});

describe('Phase 35 – only your darts count', () => {
  // The computer starts: it misses, you check out in the second visit, then it wins a round.
  const events = [...bot(...MISS), ...you(...MISS), ...bot(...MISS), ...you('S20', 'D10'), ...you('Miss', 'Miss', 'Miss'), ...bot('D20')];
  const session = { id: 'd', modeId: finishDuel.id, config: forty({ firstThrow: 1, target: 2 }), events, createdAt: 1 };

  it('in the throw analysis', () => {
    const d = thrownDarts(session);
    expect(d.map((x) => x.hit)).toEqual(['Miss', 'Miss', 'Miss', 'S20', 'D10', 'Miss', 'Miss', 'Miss']);
    expect(d.map((x) => x.dartInVisit)).toEqual([0, 1, 2, 0, 1, 0, 1, 2]);
    expect(d[0]!.aim).toBe('D20');
  });

  it('in the finish map, as visits of their own kind', () => {
    const at = (n: number) => finishMap([session], gaussianModel(17)).find((c) => c.score === n)!;
    expect(at(40).board).toMatchObject({ visits: 3, checkouts: 1, duel: 3, x01: 0, trainer: 0, ladder: 0 });
  });

  it('a duel you never threw in is not a training day', () => {
    const day = () => '2026-12-23';
    expect(trainingDays([{ ...session, events: bot('Miss') }], day).size).toBe(0);
    expect(trainingDays([session], day).size).toBe(1);
  });

  it('your highest checkout is a personal best; the computer\'s is not', () => {
    const done = { ...session, finished: true };
    expect(sessionMetrics(done)).toEqual([expect.objectContaining({ key: 'duel', value: 40, better: 'higher' })]);
    expect(sessionMetrics({ ...done, events: [...bot('D20')] })).toEqual([]);
  });

  it('can be imported and read', () => {
    expect(isReadableSession(session)).toBe(true);
    expect(isReadableSession({ ...session, config: {} })).toBe(false);
  });
});

describe('Phase 35 – undo', () => {
  it('takes back the computer\'s darts together with your last one', () => {
    const events = [...you(...MISS), ...bot('Miss', 'Miss')];
    expect(undoCount(events)).toBe(3);
    const undone = [...events, ...Array.from({ length: 3 }, () => ({ type: 'undo' as const }))];
    expect(effectiveEvents<FinishDuelEvent>(undone)).toHaveLength(2);
    expect(undoCount(undone)).toBe(1);
  });

  it('nothing to undo while only the computer has thrown', () => {
    expect(undoCount([])).toBe(0);
    expect(undoCount(bot('Miss', 'Miss'))).toBe(0);
  });
});
