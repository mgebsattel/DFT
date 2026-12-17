/** Phase 9 – 121: a checkout ladder. Check out within 9 darts and the target goes up by one. */
import { describe, expect, it } from 'vitest';
import { bestRoute, formatRoute } from '@dft/core';
import { MODE_REGISTRY, oneTwentyOne, replay, thrownDarts, type OneTwentyOneConfig, type OneTwentyOneEvent } from '@dft/modes';

const cfg = (patch: Partial<OneTwentyOneConfig> = {}): OneTwentyOneConfig => ({ ...oneTwentyOne.defaultConfig, ...patch });
const darts = (...hits: string[]): OneTwentyOneEvent[] => hits.map((hit) => ({ type: 'dart', hit }));
const misses = (n: number) => darts(...Array.from({ length: n }, () => 'Miss'));
const CHECK_121 = darts('T20', 'S11', 'Bull'); // 60 + 11 + 50
const CHECK_122 = darts('T20', 'T20', 'D1');

describe('Phase 9 – 121', () => {
  it('is a finishing mode on the Play page', () => {
    expect(MODE_REGISTRY.find((m) => m.id === oneTwentyOne.id)).toMatchObject({ name: '121', status: 'available', phase: 9 });
  });

  it('starts on 121; checking out moves the target up by one', () => {
    const s0 = oneTwentyOne.init(cfg());
    expect(s0.target).toBe(121);
    expect(s0.current).toMatchObject({ remaining: 121, dartsLeft: 3, visit: 1 });
    const s = replay(oneTwentyOne, cfg(), CHECK_121);
    expect(s.target).toBe(122);
    expect(s.safe).toBe(121);
    expect(s.history[0]).toMatchObject({ target: 121, checkedOut: true, darts: 3 });
  });

  it('gives 3 visits; a bust ends the visit and the next one starts from the visit start', () => {
    // T20 T20 leaves 1: a bust with double out. Visit 2 starts on 121 again.
    let s = replay(oneTwentyOne, cfg(), darts('T20', 'T20'));
    expect(s.current).toMatchObject({ remaining: 121, dartsLeft: 3, visit: 2 });
    s = replay(oneTwentyOne, cfg(), [...darts('T20', 'T20'), ...CHECK_121]);
    expect(s.history[0]).toMatchObject({ target: 121, checkedOut: true, darts: 5 });
    // Nine darts without a checkout fail the target.
    s = replay(oneTwentyOne, cfg(), misses(9));
    expect(s.history[0]).toMatchObject({ target: 121, checkedOut: false, darts: 9 });
  });

  it('after a miss: back to your last checkout, try the same again, or back to the start', () => {
    const play = [...CHECK_121, ...CHECK_122, ...misses(9)]; // 121 ✓, 122 ✓, 123 ✗
    expect(replay(oneTwentyOne, cfg(), play).target).toBe(122);
    expect(replay(oneTwentyOne, cfg({ onMiss: 'stay' }), play).target).toBe(123);
    expect(replay(oneTwentyOne, cfg({ onMiss: 'start' }), play).target).toBe(121);
    // Before any checkout, "last checkout" is the start.
    expect(replay(oneTwentyOne, cfg(), misses(9)).target).toBe(121);
  });

  it('fewer visits per target, other starts; targets nobody can check out are skipped', () => {
    // One visit at 158: T20 T20 D19 → next is 159 (a bogey number) → 160.
    const s = replay(oneTwentyOne, cfg({ start: 158, visits: 1 }), darts('T20', 'T20', 'D19'));
    expect(s.target).toBe(160);
    expect(replay(oneTwentyOne, cfg({ visits: 1 }), misses(3)).history[0]).toMatchObject({ checkedOut: false, darts: 3 });
  });

  it('plans every dart: the best route, or a set-up when there is no finish this visit', () => {
    expect(oneTwentyOne.plan(oneTwentyOne.init(cfg()))).toEqual(formatRoute(bestRoute(121, 3)!).split(' '));
    const high = oneTwentyOne.init(cfg({ start: 200 }));
    expect(oneTwentyOne.plan(high)).toHaveLength(3); // 200 can't be finished in one visit: score/set up
    expect(oneTwentyOne.explainCurrent(oneTwentyOne.init(cfg()))?.recommended).toBeTruthy();
  });

  it('ends after the chosen number of targets, or when you stop; the summary shows your ceiling', () => {
    const two = replay(oneTwentyOne, cfg({ rounds: 2 }), [...CHECK_121, ...misses(9)]);
    expect(oneTwentyOne.isFinished(two)).toBe(true);
    expect(oneTwentyOne.summary(two)).toMatchObject({ rounds: 2, successes: 1, successRate: 0.5, highest: 121, dartsPerCheckout: 3 });
    const open = cfg({ rounds: null });
    expect(oneTwentyOne.isFinished(replay(oneTwentyOne, open, CHECK_121))).toBe(false);
    const ended = replay(oneTwentyOne, open, [...CHECK_121, { type: 'end' }]);
    expect(oneTwentyOne.isFinished(ended)).toBe(true);
    // A target in progress when you stop doesn't count.
    expect(oneTwentyOne.summary(replay(oneTwentyOne, open, [...CHECK_121, ...darts('S20'), { type: 'end' }])).rounds).toBe(1);
  });

  it('keeps every dart with its aim for the throw analysis', () => {
    const events: OneTwentyOneEvent[] = [{ type: 'dart', hit: 'T20', aim: 'T20', at: { x: 0, y: 100 } }, ...darts('S11', 'Bull')];
    const thrown = thrownDarts({ modeId: oneTwentyOne.id, config: cfg(), events });
    expect(thrown).toHaveLength(3);
    expect(thrown[0]).toMatchObject({ hit: 'T20', aim: 'T20', at: { x: 0, y: 100 }, dartInVisit: 0 });
    expect(thrown[1]!.aim).toBeTruthy(); // the plan at that moment
  });
});
