/** Phase 39 – quicker restarts: a rematch from a stored session, and which sessions can be resumed. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, aroundTheClock, finishDuel, oneTwentyOne, openSessions, rematchConfig, scoring, x01,
} from '@dft/modes';

const old = { favouriteDoubles: [16], weights: { doubles: 3 }, throwSigma: 40, throwSpec: { sx: 40, sy: 30, bx: 1, by: 2 }, doubleRatios: { 16: 2 } };
const now = { strategy: { favouriteDoubles: [20] }, scatter: { throwSigma: 12 }, seed: 99, even: { name: 'Even', sigma: 12 } };
const again = (modeId: string, config: unknown) => rematchConfig({ modeId, config }, now) as Record<string, unknown>;

describe('Phase 39 – rematch', () => {
  it.each([
    ['X01', x01.id, { ...DEFAULT_X01_CONFIG, ...old }],
    ['121', oneTwentyOne.id, { ...oneTwentyOne.defaultConfig, ...old }],
    ['duel', finishDuel.id, { ...finishDuel.defaultConfig, ...old }],
    ['checkout trainer', 'checkout-drill', { ...DEFAULT_DRILL_CONFIG, ...old }],
    ['set-up trainer', 'setup-drill', { ...DEFAULT_SETUP_CONFIG, ...old }],
  ])('%s: your strategy as it is now, with nothing left of the old one', (_, mode, config) => {
    const c = again(mode, config);
    expect(c.favouriteDoubles).toEqual([20]);
    for (const k of ['weights', 'throwSigma', 'throwSpec', 'doubleRatios']) expect(c).not.toHaveProperty(k);
  });

  it('X01: same rules, players, profiles and computer; new darts for it; the next player starts', () => {
    const config = { ...DEFAULT_X01_CONFIG, startScore: 301, outRule: 'master', players: ['You', 'Sam', 'Computer'], profiles: ['default', 'p-sam', null], bots: { 2: 17 }, seed: 4, firstThrow: 2 };
    expect(again(x01.id, config)).toEqual({ ...config, favouriteDoubles: [20], seed: 99, firstThrow: 0 });
    expect(again(x01.id, { ...config, firstThrow: undefined }).firstThrow).toBe(1);
  });

  it('X01 alone stays as it was: no seed, no starter', () => {
    const c = again(x01.id, { ...DEFAULT_X01_CONFIG, startScore: 170 });
    expect(c.startScore).toBe(170);
    expect(c).not.toHaveProperty('seed');
    expect(c).not.toHaveProperty('firstThrow');
  });

  it('duel: new finishes, the other side starts; "your level" follows your level, a named one stays', () => {
    const c = again(finishDuel.id, { ...finishDuel.defaultConfig, seed: 1, firstThrow: 0, opponent: { name: 'Even', sigma: 30 } });
    expect(c).toMatchObject({ seed: 99, firstThrow: 1, opponent: { sigma: 12 } });
    expect(again(finishDuel.id, { ...finishDuel.defaultConfig, opponent: { name: 'Club', sigma: 17 } }).opponent).toEqual({ name: 'Club', sigma: 17 });
  });

  it('drills: same finishes to choose from, new draw', () => {
    const source = { kind: 'weighted', min: 40, max: 81, excludeBogeys: true, chosen: true, weights: { 40: 1, 81: 1 } };
    expect(again('checkout-drill', { ...DEFAULT_DRILL_CONFIG, source, seed: 1, outRule: 'master' })).toMatchObject({ source, seed: 99, outRule: 'master' });
    expect(again('setup-drill', { ...DEFAULT_SETUP_CONFIG, scores: [200], seed: 1 })).toMatchObject({ scores: [200], seed: 99 });
  });

  it.each([
    [aroundTheClock.id, { ...aroundTheClock.defaultConfig, targets: [16, 8] }],
    [scoring.id, { ...scoring.defaultConfig, aim: 'T18' }],
    // Cricket changes who starts since phase 40, see there.
  ])('%s: exactly the same settings', (mode, config) => expect(again(mode, config)).toEqual(config));
});

describe('Phase 39 – resume', () => {
  const DAY = 86_400_000, NOW = 100 * DAY;
  const dart = { type: 'dart', hit: 'S1' };
  const s = (id: string, o: object = {}) => ({ id, modeId: x01.id, config: DEFAULT_X01_CONFIG, events: [dart], createdAt: NOW - DAY, updatedAt: NOW - DAY, finished: false, ...o });
  const ids = (rows: ReturnType<typeof s>[], hiddenAt?: number) => openSessions(rows, { now: NOW, ...(hiddenAt ? { hiddenAt } : {}) }).map((r) => r.id);

  it('the one played last comes first, whenever it was started', () => {
    expect(ids([s('new'), s('old', { createdAt: 1, updatedAt: NOW - 5 })])).toEqual(['old', 'new']);
  });
  it('not: finished, without a dart of yours, taken back, damaged, or older than a week', () => {
    expect(ids([
      s('finished', { finished: true }), s('empty', { events: [] }), s('undone', { events: [dart, { type: 'undo' }] }),
      s('bot', { events: [{ ...dart, bot: true }] }), s('damaged', { config: null }), s('week', { updatedAt: NOW - 8 * DAY }), s('ok'),
    ])).toEqual(['ok']);
  });
  it('hidden ones come back once you play them again', () => {
    const rows = [s('a', { updatedAt: NOW - 50 }), s('b', { updatedAt: NOW - 10 })];
    expect(ids(rows, NOW - 30)).toEqual(['b']);
  });
});
