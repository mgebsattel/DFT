/** Phase 2 – personalisation: the trainer learns where the player is weak (UI specs in apps/web/test). */
import { describe, expect, it } from 'vitest';
import { bestRoute, finishPool, formatRoute } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, checkoutDrill, deviations, finishStats, strategyOptions, weakestFinishes, weakestOnlyWeights, weaknessWeights,
  type CheckoutDrillConfig, type DrillEvent,
} from '@dft/modes';
import { DEFAULT_SETTINGS, createMemoryRepositories } from '@dft/storage';

const quiz = (score: number, o: Partial<CheckoutDrillConfig> = {}): CheckoutDrillConfig => ({
  ...DEFAULT_DRILL_CONFIG, style: 'quiz', rounds: null, source: { kind: 'fixed', score }, ...o,
});
const session = (config: CheckoutDrillConfig, events: DrillEvent[]) => ({ config, events });
const answers = (...routes: string[]): DrillEvent[] => routes.map((r) => ({ type: 'answer', route: r.split(' ') }));

describe('Phase 2 – personalisation', () => {
  it('tracks success rate per finish across sessions', () => {
    const stats = finishStats([
      session(quiz(81), answers('T19 D12', 'S20 D20')), // second answer doesn't check out 81
      session(quiz(81), answers('T19 D12')),
      session({ ...quiz(40), style: 'board' }, [{ type: 'dart', hit: 'D20' }]),
    ]);
    expect(stats[81]).toMatchObject({ attempts: 3, successes: 2 });
    expect(stats[81]!.rate).toBeCloseTo(2 / 3);
    expect(stats[40]).toMatchObject({ attempts: 1, successes: 1, board: { attempts: 1, successes: 1 } });
    expect(stats[50]).toBeUndefined();
  });

  it('keeps darts thrown at the board apart from quiz answers', () => {
    const sessions = [
      session(quiz(81), answers('T19 D12', 'T19 D12')),
      session({ ...quiz(40), style: 'board' }, [{ type: 'dart', hit: 'S20' }, { type: 'dart', hit: 'MISS' }, { type: 'dart', hit: 'MISS' }]),
      session({ ...quiz(81), style: 'sim' }, [{ type: 'aim', aim: 'T19' }] as unknown as DrillEvent[]),
    ];
    const board = finishStats(sessions, { style: 'board' });
    expect(Object.keys(board)).toEqual(['40']);
    expect(board[40]).toMatchObject({ attempts: 1, successes: 0 });
    const asked = finishStats(sessions, { style: 'quiz' });
    expect(Object.keys(asked)).toEqual(['81']);
    expect(asked[81]).toMatchObject({ attempts: 2, successes: 2 });
  });

  it('picks weak finishes more often ("weakest first" selection)', () => {
    const stats = finishStats([
      session(quiz(61), answers('S20 D20', 'S20 D20', 'S20 D20', 'S20 D20')), // never checks out 61 (a working second-best route would earn partial credit)
      session(quiz(62), answers('T10 D16', 'T10 D16', 'T10 D16', 'T10 D16')), // always right
    ]);
    expect(weakestFinishes(stats, { min: 61, max: 62 })[0]!.score).toBe(61);

    const weights = weaknessWeights(stats, [61, 62]);
    let s = checkoutDrill.init({ ...DEFAULT_DRILL_CONFIG, rounds: 400, source: { kind: 'weighted', min: 61, max: 62, excludeBogeys: true, weights } });
    const counts: Record<number, number> = { 61: 0, 62: 0 };
    while (s.current) { counts[s.current.score]!++; s = checkoutDrill.apply(s, { type: 'skip' }); }
    expect(counts[61]).toBeGreaterThan(counts[62]! * 2);
    expect(counts[62]).toBeGreaterThan(0); // strong finishes still come up
  });

  it('weak finishes still dominate a full 2–170 drill, where almost everything is unplayed', () => {
    const stats = finishStats([session(quiz(61), answers('S20 D20', 'S20 D20', 'S20 D20'))]);
    const pool = finishPool({ min: 2, max: 170 });
    let s = checkoutDrill.init({ ...DEFAULT_DRILL_CONFIG, rounds: 400, source: { kind: 'weighted', min: 2, max: 170, excludeBogeys: true, weights: weaknessWeights(stats, pool) } });
    let weak = 0;
    const seen = new Set<number>();
    while (s.current) { if (s.current.score === 61) weak++; seen.add(s.current.score); s = checkoutDrill.apply(s, { type: 'skip' }); }
    expect(weak / 400).toBeGreaterThanOrEqual(0.2); // "far more often": ≥ 20% vs 0.6% uniform
    expect(seen.size).toBeGreaterThan(50); // unplayed finishes still come up
  });

  it('can drill only the weakest finishes', () => {
    const stats = finishStats([
      session(quiz(61), answers('S20 D20', 'S20 D20')),
      session(quiz(62), answers('T10 D16')),
    ]);
    const weights = weakestOnlyWeights(stats, finishPool({ min: 2, max: 170 }), 1);
    let s = checkoutDrill.init({ ...DEFAULT_DRILL_CONFIG, rounds: 20, source: { kind: 'weighted', min: 2, max: 170, excludeBogeys: true, weights } });
    while (s.current) { expect(s.current.score).toBe(61); s = checkoutDrill.apply(s, { type: 'skip' }); }
  });

  it('lets the player store their own strategy profile and drills use it', async () => {
    const { settings } = createMemoryRepositories();
    await settings.save({ ...DEFAULT_SETTINGS, strategyWeights: { preference: 4 }, favouriteDoubles: [20] });
    const saved = await settings.load();
    expect(saved.strategyWeights).toEqual({ preference: 4 });

    const cfg = quiz(56, { weights: saved.strategyWeights ?? undefined, favouriteDoubles: saved.favouriteDoubles });
    const mine = bestRoute(56, 3, strategyOptions(cfg));
    expect(formatRoute(mine!).endsWith('D20')).toBe(true);
    expect(checkoutDrill.plan(checkoutDrill.init(cfg))?.at(-1)).toBe('D20');
  });

  it('shows where the player deviates from the recommended route most often', () => {
    const list = deviations([
      session(quiz(81), answers('T15 D18')),
      session(quiz(69), answers('T15 D12')),
      session(quiz(78), answers('T14 D18')),
      session(quiz(100), answers('T20 S10 D15')),
    ]);
    expect(list[0]).toMatchObject({ kind: 'finishing-double', count: 2 });
    expect(list[0]!.text).toMatch(/D18/);
    expect(list.some((d) => d.kind === 'extra-dart' && d.scores.includes(100))).toBe(true);
  });
});
