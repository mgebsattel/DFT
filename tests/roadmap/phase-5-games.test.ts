/** Phase 5 – X01 and training games. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_X01_CONFIG, aroundTheClock, bobs27, cricket, replay, x01, x01Stats,
  type CricketEvent, type X01Config, type X01Event,
} from '@dft/modes';
import { createMemoryRepositories, exportBundle, importBundle } from '@dft/storage';

const darts = (...hits: string[]): X01Event[] => hits.map((hit) => ({ type: 'dart', hit }));

describe('Phase 5 – X01 and training games', () => {
  it('plays X01 legs and sets (301/501, in/out rules, several players)', () => {
    const cfg: X01Config = { ...DEFAULT_X01_CONFIG, startScore: 101, players: ['Ann', 'Ben'], legsToWinSet: 2, setsToWin: 1 };
    // Leg 1: Ann T20 S1 (60+1 → 40), Ben misses, Ann D20 → Ann wins the leg.
    let s = replay(x01, cfg, darts('T20', 'S1', 'Miss', 'Miss', 'Miss', 'Miss', 'D20'));
    expect(s.players[0]!.legs).toBe(1);
    expect(s.legStarter).toBe(1); // Ben throws first in leg 2
    expect(s.current).toBe(1);
    // Bust: Ben on 101 scores 60 + 40 = 100 → 1 left is a bust (double out); score goes back to 101.
    s = replay(x01, cfg, [...darts('T20', 'S1', 'Miss', 'Miss', 'Miss', 'Miss', 'D20'), ...darts('T20', 'D20')]);
    expect(s.players[1]!.remaining).toBe(101);
    expect(s.current).toBe(0);
    // Leg 2 to Ann as well → set and match.
    s = replay(x01, cfg, [
      ...darts('T20', 'S1', 'Miss', 'Miss', 'Miss', 'Miss', 'D20'),
      ...darts('Miss', 'Miss', 'Miss'), ...darts('T19', 'D2', 'Miss'), ...darts('Miss', 'Miss', 'Miss'), ...darts('D20'),
    ]);
    expect(s.players[0]!.sets).toBe(1);
    expect(s.winner).toBe(0);
    expect(x01.isFinished(s)).toBe(true);
    // Double in: nothing counts until a double.
    const din = replay(x01, { ...DEFAULT_X01_CONFIG, startScore: 301, inRule: 'double' }, darts('T20', 'D10', 'T20'));
    expect(din.players[0]!.remaining).toBe(301 - 20 - 60);
    // Hints: the checkout route when on a finish, set-up aims above 170.
    expect(x01.hint(replay(x01, { ...DEFAULT_X01_CONFIG, startScore: 501 }, []))!.kind).toBe('setup');
    expect(x01.hint(replay(x01, { ...DEFAULT_X01_CONFIG, startScore: 81 }, []))).toMatchObject({ kind: 'checkout', route: ['T19', 'D12'] });
    // Hints follow the player's strategy (favourites + weights), like the drills.
    const mine = x01.hint(x01.init({ ...DEFAULT_X01_CONFIG, startScore: 56, favouriteDoubles: [20], weights: { preference: 4 } }));
    expect(mine).toMatchObject({ kind: 'checkout' });
    expect(mine && 'route' in mine ? mine.route.at(-1) : null).toBe('D20');
    // Straight out finishes on any segment; master out on doubles or trebles only.
    const straight = { ...DEFAULT_X01_CONFIG, startScore: 3, outRule: 'straight' as const };
    expect(x01.hint(x01.init(straight))).toMatchObject({ kind: 'checkout', route: ['S3'] });
    expect(x01.isFinished(replay(x01, straight, darts('S3')))).toBe(true);
    const master = { ...DEFAULT_X01_CONFIG, startScore: 3, outRule: 'master' as const };
    expect(x01.isFinished(replay(x01, master, darts('S3')))).toBe(false);
    expect(x01.isFinished(replay(x01, master, darts('T1')))).toBe(true);
  });

  it('plays Around the Clock', () => {
    const cfg = { ...aroundTheClock.defaultConfig, includeBull: true };
    let s = aroundTheClock.init(cfg);
    expect(s.target).toBe(1);
    s = aroundTheClock.apply(s, { type: 'dart', hit: 'S2' }); // wrong number
    s = aroundTheClock.apply(s, { type: 'dart', hit: 'T1' }); // any ring of the target counts
    expect(s.target).toBe(2);
    for (let n = 2; n <= 20; n++) s = aroundTheClock.apply(s, { type: 'dart', hit: `S${n}` });
    expect(s.target).toBe(25);
    s = aroundTheClock.apply(s, { type: 'dart', hit: '25' });
    expect(aroundTheClock.isFinished(s)).toBe(true);
    expect(aroundTheClock.summary(s)).toMatchObject({ darts: 22, successes: 21 });
    // Doubles variant: only the double of the target counts.
    let d = aroundTheClock.init({ ...aroundTheClock.defaultConfig, ring: 'double' });
    d = aroundTheClock.apply(d, { type: 'dart', hit: 'S1' });
    d = aroundTheClock.apply(d, { type: 'dart', hit: 'D1' });
    expect(d.target).toBe(2);
  });

  it("plays Bob's 27", () => {
    let s = bobs27.init(bobs27.defaultConfig);
    expect(s.score).toBe(27);
    expect(s.target).toBe(1); // D1 first
    s = bobs27.apply(s, { type: 'round', hits: 2 }); // +2×2
    expect(s.score).toBe(31);
    s = bobs27.apply(s, { type: 'round', hits: 0 }); // −4
    expect(s.score).toBe(27);
    // Missing everything from D3 on ends the game once the score drops to zero or below.
    for (let i = 0; i < 5; i++) s = bobs27.apply(s, { type: 'round', hits: 0 });
    expect(bobs27.isFinished(s)).toBe(true);
    expect(s.score).toBeLessThanOrEqual(0);
    // A full game goes D1–D20 then the bull.
    let full = bobs27.init(bobs27.defaultConfig);
    for (let i = 0; i < 21; i++) full = bobs27.apply(full, { type: 'round', hits: 1 });
    expect(bobs27.isFinished(full)).toBe(true);
    expect(full.score).toBe(27 + 2 * 210 + 50);
  });

  it('plays Cricket', () => {
    const cfg = { ...cricket.defaultConfig, players: ['Ann', 'Ben'] };
    const ev = (...hits: string[]): CricketEvent[] => hits.map((hit) => ({ type: 'dart', hit }));
    // Ann: T20 closes 20, then S20 scores 20 (Ben hasn't closed it).
    let s = replay(cricket, cfg, ev('T20', 'S20', 'S1'));
    expect(s.players[0]!.marks[20]).toBe(3);
    expect(s.players[0]!.points).toBe(20);
    expect(s.current).toBe(1);
    // Ben closes 20; Ann's further 20s no longer score.
    s = replay(cricket, cfg, [...ev('T20', 'S20', 'S1'), ...ev('T20', 'Miss', 'Miss'), ...ev('S20')]);
    expect(s.players[0]!.points).toBe(20);
    // Close everything with more points → win.
    const all = ['T20', 'T19', 'T18', 'T17', 'T16', 'T15', 'Bull', '25'];
    const seq: CricketEvent[] = [];
    for (let i = 0; i < all.length; i += 3) {
      seq.push(...ev(...all.slice(i, i + 3)));
      if (i + 3 < all.length || all.slice(i, i + 3).length === 3) seq.push(...ev('Miss', 'Miss', 'Miss'));
    }
    const w = replay(cricket, cfg, seq);
    expect(w.winner).toBe(0);
    expect(cricket.isFinished(w)).toBe(true);
  });

  it('shows a stats dashboard (3-dart average, first 9, checkout %, doubles hit rate)', () => {
    const cfg: X01Config = { ...DEFAULT_X01_CONFIG, startScore: 141 };
    // 141: T20 T19 (24 left), S12 misses the double (12 left), next visit D6 checks out.
    const s = replay(x01, cfg, darts('T20', 'T19', 'S12', 'D6'));
    const st = x01Stats([{ config: cfg, events: darts('T20', 'T19', 'S12', 'D6') }]);
    expect(x01.isFinished(s)).toBe(true);
    expect(st.legsWon).toBe(1);
    expect(st.darts).toBe(4);
    expect(st.threeDartAverage).toBeCloseTo((141 / 4) * 3, 6);
    expect(st.first9Average).toBeCloseTo((141 / 4) * 3, 6);
    // Darts at a double: thrown on a one-dart finish (24 and 12); one of the two hit.
    expect(st.dartsAtDouble).toBe(2);
    expect(st.doublesHitRate).toBe(0.5);
    // Checkout %: legs won per visit that started on a finish (141 and 12).
    expect(st.checkoutRate).toBe(0.5);
    expect(st.highestCheckout).toBe(12);
  });

  it('moves sessions between devices (export / import with merge)', async () => {
    const a = createMemoryRepositories();
    const b = createMemoryRepositories();
    const rec = (id: string, updatedAt: number) => ({ id, modeId: 'x01', config: {}, events: [], createdAt: 1, updatedAt, finished: false, summary: null });
    await a.sessions.save(rec('s1', 5));
    await a.sessions.save(rec('s2', 5));
    await b.sessions.save(rec('s2', 9)); // newer on b
    const result = await importBundle(b, await exportBundle(a));
    expect(result).toEqual({ added: 1, updated: 0, kept: 1 });
    expect((await b.sessions.get('s2'))!.updatedAt).toBe(9);
    expect(await b.sessions.list()).toHaveLength(2);
    await expect(importBundle(b, { format: 'other' } as never)).rejects.toThrow(/not a DFT export/);
  });

  it('lets you choose who throws first; the start alternates after that', () => {
    const cfg: X01Config = { ...DEFAULT_X01_CONFIG, startScore: 101, players: ['Ann', 'Ben'], legsToWinSet: 2, firstThrow: 1 };
    let s = x01.init(cfg);
    expect(s.current).toBe(1);
    s = replay(x01, cfg, darts('T20', 'S1', 'D20')); // Ben checks out 101 in his first visit
    expect(s.players[1]!.legs).toBe(1);
    expect(s.current).toBe(0); // Ann starts leg 2
    expect(x01.init({ ...cfg, firstThrow: 5 }).current).toBe(0); // out of range: the first player
  });

  it.todo('syncs sessions live between devices (optional backend)');
});
