/** Phase 3 – transitions: setting up a finish from above 170 or from a bogey number. */
import { describe, expect, it } from 'vitest';
import { S, T, adviseSetup, canFinish, formatRoute, judgeSetup, leaveTable, leaveValue, scoreOf } from '@dft/core';
import { DEFAULT_SETUP_CONFIG, MODE_REGISTRY, replay, setupDrill, type SetupDrillConfig } from '@dft/modes';

const sum = (r: readonly { ring: string }[]) => r.reduce((s, x) => s + scoreOf(x as never), 0);

describe('Phase 3 – transitions to finishes', () => {
  it('rates every leave 2–170 (leave value table)', () => {
    const table = leaveTable();
    expect(table).toHaveLength(169);
    const v = (n: number) => table.find((l) => l.score === n)!.value;
    expect(v(32)).toBeGreaterThan(v(100)); // a one-dart finish beats a two-dart finish
    expect(v(100)).toBeGreaterThan(v(170)); // a two-dart finish beats a three-dart finish
    expect(v(169)).toBe(0); // bogey: no finish
    expect(table.every((l) => l.value >= 0 && l.value <= 1)).toBe(true);
    expect(leaveValue(40)).toBeGreaterThan(leaveValue(41));
  });

  it('advises what to score from 171–300 to leave a good finish, with reasons', () => {
    for (const start of [171, 201, 237, 260, 300]) {
      const a = adviseSetup(start);
      expect(a.aims.length, `${start}`).toBe(3);
      expect(a.leave).toBe(start - sum(a.aims));
      expect(a.reasons.length, `${start}`).toBeGreaterThan(0);
    }
    // When a finish is in reach the advice leaves one, rather than just scoring big.
    const a = adviseSetup(230);
    expect(canFinish(a.leave, 3)).toBe(true);
    expect(formatRoute(a.leaveRoute!)).not.toBe('');
  });

  it('tells a player on a bogey number which leave to aim for', () => {
    for (const bogey of [159, 162, 163, 165, 166, 168, 169]) {
      const a = adviseSetup(bogey);
      expect(canFinish(a.leave, 3), `${bogey} → ${a.leave}`).toBe(true);
      expect(a.leaveRoute).not.toBeNull();
    }
  });

  it('judges a player\'s set-up plan against the advice', () => {
    expect(judgeSetup(adviseSetup(237).aims, 237).isRecommended).toBe(true);
    const weak = judgeSetup([S(1), S(1), S(1)], 237);
    expect(weak.leave).toBe(234);
    expect(weak.isRecommended).toBe(false);
    expect(weak.reasons.length).toBeGreaterThan(0);
    expect(judgeSetup([T(20), T(20), T(20)], 229).leave).toBe(49);
  });

  it('offers a setup drill: from a random score in a range, set up a finish in one visit', () => {
    expect(MODE_REGISTRY.find((m) => m.id === 'setup-drill')?.status).toBe('available');
    const cfg: SetupDrillConfig = { ...DEFAULT_SETUP_CONFIG, style: 'board', min: 171, max: 300, rounds: 3, seed: 5 };
    let s = setupDrill.init(cfg);
    expect(s.current!.start).toBeGreaterThanOrEqual(171);
    expect(s.current!.start).toBeLessThanOrEqual(300);
    expect(setupDrill.plan(s)?.length).toBe(3);
    // Throw the plan exactly: the leave is a finish.
    for (const aim of setupDrill.plan(s)!) s = setupDrill.apply(s, { type: 'dart', hit: aim });
    expect(s.history[0]).toMatchObject({ outcome: 'set-up' });
    expect(canFinish(s.history[0]!.leave!, 3)).toBe(true);
    // Replays are deterministic, like every mode.
    expect(replay(setupDrill, cfg, [{ type: 'skip' }])).toEqual(replay(setupDrill, cfg, [{ type: 'skip' }]));
  });
});
