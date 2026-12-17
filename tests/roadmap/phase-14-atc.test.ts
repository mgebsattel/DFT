/** Phase 14 – Around the Clock variants: jump by ring, jump by value, and how many bulls finish it. */
import { describe, expect, it } from 'vitest';
import { aroundTheClock, atcJumps, personalBests, replay, thrownDarts, type AroundTheClockConfig, type DatedSession } from '@dft/modes';

const play = (config: AroundTheClockConfig, ...hits: string[]) => replay(aroundTheClock, config, hits.map((hit) => ({ type: 'dart' as const, hit })));

describe('Phase 14 – jump by ring', () => {
  const cfg: AroundTheClockConfig = { ring: 'any', includeBull: true, jump: 'ring' };

  it('single: next number; double: skip one; treble: skip two', () => {
    expect(play(cfg, 'S1').target).toBe(2);
    expect(play(cfg, 'D1').target).toBe(3);
    expect(play(cfg, 'T1').target).toBe(4);
    expect(play(cfg, 'T1', 'D4', 'S6').target).toBe(7);
    expect(play(cfg, 'S2').target).toBe(1); // wrong number: stay
  });

  it('past 20 goes to the bull', () => {
    const s = play(cfg, ...Array.from({ length: 6 }, (_, i) => `T${1 + 3 * i}`)); // 1,4,7,10,13,16
    expect(s.target).toBe(19);
    expect(play(cfg, ...Array.from({ length: 6 }, (_, i) => `T${1 + 3 * i}`), 'D19').target).toBe(25);
    expect(aroundTheClock.isFinished(play({ ...cfg, includeBull: false }, ...Array.from({ length: 6 }, (_, i) => `T${1 + 3 * i}`), 'D19'))).toBe(true);
  });
});

describe('Phase 14 – jump by value', () => {
  const cfg: AroundTheClockConfig = { ring: 'any', includeBull: true, jump: 'value' };

  it('to the number after what you scored: T3 (9) → 10, D10 (20) → bull, a single → next', () => {
    expect(play(cfg, 'S1', 'S2', 'T3').target).toBe(10);
    expect(play(cfg, 'S1', 'S2', 'T3', 'D10').target).toBe(25);
    expect(play(cfg, 'D1').target).toBe(3);
    expect(play(cfg, 'T1').target).toBe(4);
    expect(play(cfg, 'S1', 'T2').target).toBe(7);
    expect(play(cfg, 'S1', 'S2', 'S3', 'T4').target).toBe(13);
  });

  it('shows where each ring would take you', () => {
    expect(atcJumps(cfg, 3)).toEqual({ single: 4, double: 7, treble: 10 });
    expect(atcJumps(cfg, 10)).toEqual({ single: 11, double: 25, treble: 25 });
    expect(atcJumps({ ...cfg, jump: 'ring' }, 19)).toEqual({ single: 20, double: 25, treble: 25 });
    expect(atcJumps({ ...cfg, includeBull: false }, 10)).toEqual({ single: 11, double: null, treble: null }); // null = done
    expect(atcJumps({ ring: 'any', includeBull: true }, 3)).toBeNull(); // normal: no jumps
  });
});

describe('Phase 14 – bulls to finish', () => {
  const toBull = ['T1', 'T4', 'T7', 'T10', 'T13', 'T16', 'D19']; // jump by ring: 1 → … → 19 → bull

  it('outer bull counts 1, bull counts 2; done once you have enough', () => {
    const cfg: AroundTheClockConfig = { ring: 'any', includeBull: true, jump: 'ring', bulls: 3 };
    let s = play(cfg, ...toBull, '25');
    expect(s.target).toBe(25);
    expect(s.bullPoints).toBe(1);
    s = play(cfg, ...toBull, '25', 'S5', 'Bull');
    expect(aroundTheClock.isFinished(s)).toBe(true);
    expect(s.perTarget.at(-1)).toEqual({ target: 25, darts: 3 });
    expect(aroundTheClock.isFinished(play(cfg, ...toBull, 'Bull'))).toBe(false); // 2 of 3
    expect(aroundTheClock.isFinished(play(cfg, ...toBull, '25', '25', '25'))).toBe(true);
  });

  it('works in the normal mode too; without a count one bull of either kind finishes as before', () => {
    const normal: AroundTheClockConfig = { ring: 'any', includeBull: true };
    const all = Array.from({ length: 20 }, (_, i) => `S${i + 1}`);
    expect(aroundTheClock.isFinished(play(normal, ...all, '25'))).toBe(true);
    expect(aroundTheClock.isFinished(play({ ...normal, bulls: 4 }, ...all, 'Bull'))).toBe(false);
    expect(aroundTheClock.isFinished(play({ ...normal, bulls: 4 }, ...all, 'Bull', 'Bull'))).toBe(true);
  });
});

describe('Phase 14 – stats', () => {
  it('jump games are their own kind of best, and their darts have no fixed aim (except the bull)', () => {
    const session = (id: string, jump: AroundTheClockConfig['jump'], hits: string[]): DatedSession => ({
      id, createdAt: id.charCodeAt(0), modeId: aroundTheClock.id, finished: true,
      config: { ring: 'any', includeBull: true, ...(jump ? { jump } : {}) }, events: hits.map((hit) => ({ type: 'dart', hit })),
    });
    const jumpGame = session('a', 'value', ['S1', 'S2', 'T3', 'D10', 'Bull']);
    const bests = personalBests([jumpGame, session('b', undefined, [...Array.from({ length: 20 }, (_, i) => `S${i + 1}`), '25'])]);
    expect(bests.find((b) => b.key === 'atc:any:value:bull')?.value).toBe(5);
    expect(bests.find((b) => b.key === 'atc:any:bull')?.value).toBe(21);
    expect(thrownDarts(jumpGame).map((d) => d.aim)).toEqual([null, null, null, null, 'Bull']);
  });
});
