import { describe, expect, it } from 'vitest';
import { finishPool } from '@dft/core';
import { checkoutDrill, DEFAULT_DRILL_CONFIG, effectiveEvents, nextRandom, replay, type CheckoutDrillConfig, type DrillEvent } from '../src';

const cfg = (o: Partial<CheckoutDrillConfig> = {}): CheckoutDrillConfig => ({ ...DEFAULT_DRILL_CONFIG, ...o });

describe('rng', () => {
  it('is deterministic and in [0, 1)', () => {
    let s = 7;
    const seq = Array.from({ length: 100 }, () => { const r = nextRandom(s); s = r.state; return r.value; });
    let t = 7;
    const again = Array.from({ length: 100 }, () => { const r = nextRandom(t); t = r.state; return r.value; });
    expect(seq).toEqual(again);
    expect(seq.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set(seq).size).toBeGreaterThan(90);
  });
});

describe('checkout drill', () => {
  it('replays to the same state (event sourcing is deterministic)', () => {
    const c = cfg({ style: 'board', seed: 99 });
    const events: DrillEvent[] = [{ type: 'dart', hit: 'T20' }, { type: 'skip' }, { type: 'dart', hit: 'S1' }];
    expect(replay(checkoutDrill, c, events)).toEqual(replay(checkoutDrill, c, events));
  });

  it('different seeds give different sequences', () => {
    const scores = (seed: number) => {
      let s = checkoutDrill.init(cfg({ seed, rounds: 10 }));
      const out: number[] = [];
      while (s.current) { out.push(s.current.score); s = checkoutDrill.apply(s, { type: 'skip' }); }
      return out;
    };
    expect(scores(1)).not.toEqual(scores(2));
    expect(scores(1)).toHaveLength(10);
  });

  it('respects dartsPerVisit when picking finishes', () => {
    let s = checkoutDrill.init(cfg({ dartsPerVisit: 2, rounds: 40, source: { kind: 'random', min: 2, max: 170, excludeBogeys: true } }));
    const pool = new Set(finishPool({ min: 2, max: 170, dartsLeft: 2 }));
    while (s.current) { expect(pool.has(s.current.score)).toBe(true); s = checkoutDrill.apply(s, { type: 'skip' }); }
  });

  it('records busts and leaves', () => {
    let s = checkoutDrill.init(cfg({ style: 'board', source: { kind: 'fixed', score: 32 } }));
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'T20' });
    expect(s.history[0]).toMatchObject({ outcome: 'bust', leave: 32 });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'S16' });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'S8' });
    s = checkoutDrill.apply(s, { type: 'dart', hit: 'S4' });
    expect(s.history[1]).toMatchObject({ outcome: 'not-finished', leave: 4 });
  });

  it('marks unreadable or non-finishing answers as illegal', () => {
    let s = checkoutDrill.init(cfg({ source: { kind: 'fixed', score: 81 } }));
    s = checkoutDrill.apply(s, { type: 'answer', route: ['T20', 'D20'] });
    s = checkoutDrill.apply(s, { type: 'answer', route: ['X9'] });
    expect(s.history.map((r) => r.outcome)).toEqual(['illegal', 'illegal']);
  });

  it('ignores events for the other style and after the end', () => {
    const quiz = checkoutDrill.init(cfg({ style: 'quiz' }));
    expect(checkoutDrill.apply(quiz, { type: 'dart', hit: 'T20' })).toBe(quiz);
    let s = checkoutDrill.init(cfg({ rounds: 1 }));
    s = checkoutDrill.apply(s, { type: 'skip' });
    expect(checkoutDrill.isFinished(s)).toBe(true);
    expect(checkoutDrill.apply(s, { type: 'skip' })).toBe(s);
  });

  it('supports open-ended sessions', () => {
    let s = checkoutDrill.init(cfg({ rounds: null }));
    for (let i = 0; i < 50; i++) s = checkoutDrill.apply(s, { type: 'skip' });
    expect(checkoutDrill.isFinished(s)).toBe(false);
  });

  it('uses favourite doubles in its plans', () => {
    const plan = (fav: number[]) => checkoutDrill.plan(checkoutDrill.init(cfg({ favouriteDoubles: fav, source: { kind: 'fixed', score: 56 } })));
    expect(plan([20])?.at(-1)).toBe('D20');
  });

  it('undo across round boundaries restores the previous round', () => {
    const events: DrillEvent[] = [{ type: 'dart', hit: 'D20' }, { type: 'undo' }];
    const s = replay(checkoutDrill, cfg({ style: 'board', source: { kind: 'fixed', score: 40 } }), events);
    expect(s.history).toHaveLength(0);
    expect(s.current).toMatchObject({ remaining: 40, dartsLeft: 3 });
    expect(effectiveEvents([{ type: 'undo' }, { type: 'skip' }])).toEqual([{ type: 'skip' }]);
  });
});
