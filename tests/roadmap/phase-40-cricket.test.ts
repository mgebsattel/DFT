/** Phase 40 – Cricket: a suggested aim, a computer opponent, every seat counted, bests; and the Insights warm-up. */
import { describe, expect, it } from 'vitest';
import { SKILL_LEVELS, fitThrowModel, gaussianModel, label, parseSegment, type AimedDart } from '@dft/core';
import {
  CRICKET_NUMBERS, aimedDartsOf, computeInsights, cricket, cricketAim, cricketBotDart, cricketModel, dartRandom, newBests, rematchConfig, replay, sampleSegment, sessionCurve, thrownDarts,
  type CricketConfig, type CricketEvent, type CricketState,
} from '@dft/modes';

const model = gaussianModel(17);
const d = (...hits: string[]): CricketEvent[] => hits.map((hit) => ({ type: 'dart', hit }));
const two: CricketConfig = { players: ['You', 'Sam'] };
/** A position: marks and points per player. */
const at = (players: { marks?: Record<number, number>; points?: number }[], current = 0): CricketState => {
  const s = cricket.init({ players: players.map((_, i) => `P${i}`) });
  return { ...s, current, players: s.players.map((p, i) => ({ ...p, marks: players[i]!.marks ?? {}, points: players[i]!.points ?? 0 })) };
};
const closed = (...ns: number[]) => Object.fromEntries(ns.map((n) => [n, 3]));

describe('Phase 40 – what to aim at', () => {
  it('starts on a high number and never on one that is no use', () => {
    expect(cricketAim(cricket.init(two), model)).toMatchObject({ kind: 'close' });
    expect(cricketAim(cricket.init(two), model)!.number).toBeGreaterThanOrEqual(19);
    // 20 and 19 are closed by both: nothing to gain there.
    const s = at([{ marks: closed(20, 19) }, { marks: closed(20, 19) }]);
    expect(cricketAim(s, model)!.number).toBeLessThanOrEqual(18);
  });
  it('scores when you are behind, closes when you lead well', () => {
    expect(cricketAim(at([{ marks: closed(20) }, { marks: closed(19), points: 57 }]), model)).toMatchObject({ aim: 'T20', kind: 'score' });
    expect(cricketAim(at([{ marks: closed(20), points: 80 }, {}]), model)).toMatchObject({ kind: 'close' });
  });
  it('everything closed but behind: only points help', () => {
    const s = at([{ marks: closed(...CRICKET_NUMBERS) }, { marks: closed(20, 19, 18, 17, 16), points: 30 }]);
    const a = cricketAim(s, model)!;
    expect(a.kind).toBe('score');
    expect([15, 25]).toContain(a.number);
  });
  it('one mark from the win it goes for the win, not for points', () => {
    const s = at([{ marks: { ...closed(20, 19, 18, 17, 16, 15), 25: 2 } }, { marks: { ...closed(20, 19, 15), 18: 2, 16: 1 } }]);
    for (const { sigma } of Object.values(SKILL_LEVELS)) expect(cricketAim(s, gaussianModel(sigma))).toMatchObject({ aim: 'Bull', kind: 'close' });
    // But closing alone doesn't win while you are behind.
    const behind = { ...s, players: [s.players[0]!, { ...s.players[1]!, points: 40 }] };
    expect(cricketAim(behind, model)).toMatchObject({ kind: 'score' });
  });
  it('alone: only what is still open; nothing once it is over', () => {
    expect(cricketAim(at([{ marks: closed(20, 19, 18, 17, 16, 25) }]), model)!.number).toBe(15);
    expect(cricketAim(at([{ marks: closed(20, 19, 18, 17, 16, 15) }]), model)).toMatchObject({ aim: 'Bull', kind: 'close' });
    expect(cricketAim({ ...cricket.init(two), winner: 0 }, model)).toBeNull();
  });
  it('beats "the highest open number first" at the same scatter', () => {
    const plain = (s: CricketState) => {
      const me = s.players[s.current]!;
      const n = CRICKET_NUMBERS.find((x) => (me.marks[x] ?? 0) < 3) ?? CRICKET_NUMBERS.find((x) => s.players.some((p) => (p.marks[x] ?? 0) < 3))!;
      return n === 25 ? 'Bull' : `T${n}`;
    };
    let won = 0;
    const games = 400;
    for (let g = 0; g < games; g++) {
      let s = cricket.init({ ...two, firstThrow: g % 2 });
      while (s.winner === null) {
        const aim = s.current === 0 ? cricketAim(s, model)!.aim : plain(s);
        s = cricket.apply(s, { type: 'dart', hit: label(sampleSegment(model, parseSegment(aim)!, dartRandom(g * 7 + 1, s.current, s.players[s.current]!.darts))) });
      }
      if (s.winner === 0) won++;
    }
    expect(won / games).toBeGreaterThan(0.54);
  }, 30000);
});

describe('Phase 40 – the computer', () => {
  const play = (c: CricketConfig) => {
    let s = cricket.init(c), n = 0;
    while (s.winner === null && n++ < 4000) s = cricket.apply(s, { type: 'dart', hit: cricketBotDart(s)!, bot: true });
    return s;
  };
  it.each(Object.values(SKILL_LEVELS))('$name: every game comes to an end, with one to three players', ({ sigma }) => {
    for (const n of [1, 2, 3]) {
      for (const seed of [1, 2, 3]) {
        const c = { players: Array.from({ length: n }, (_, i) => `P${i}`), bots: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, sigma])), seed };
        expect(play(c).winner).not.toBeNull();
      }
    }
  });
  it('a club player beats a beginner most of the time', () => {
    const wins = Array.from({ length: 100 }, (_, i) => play({ players: ['A', 'B'], bots: { 0: 17, 1: 28 }, seed: i + 1, firstThrow: i % 2 }).winner).filter((w) => w === 0).length;
    expect(wins).toBeGreaterThan(70);
  });
  it('an undo can\'t re-roll its dart, and nobody throws on the wrong turn', () => {
    const c: CricketConfig = { ...two, bots: { 1: 17 }, seed: 5 };
    const s = replay(cricket, c, d('T20', 'S1', 'S1'));
    const dart = cricketBotDart(s)!;
    const again = replay(cricket, c, [...d('T20', 'S1', 'S1'), { type: 'dart', hit: dart, bot: true }, { type: 'undo' }]);
    expect(cricketBotDart(again)).toBe(dart);
    expect(cricket.apply(s, { type: 'dart', hit: 'T20' })).toBe(s);
    const mine = cricket.init(c);
    expect(cricketBotDart(mine)).toBeNull();
    expect(cricket.apply(mine, { type: 'dart', hit: 'T20', bot: true })).toBe(mine);
  });
  it('who throws first is stored; the last visit stays readable', () => {
    const s = replay(cricket, { ...two, firstThrow: 1 }, d('T20', 'S20', 'S1'));
    expect(s.current).toBe(0);
    expect(s.lastVisit).toEqual({ player: 1, darts: ['T20', 'S20', 'S1'] });
    expect(cricket.init({ ...two, firstThrow: 9 }).current).toBe(0);
  });
});

describe('Phase 40 – your darts', () => {
  let made = 0;
  const session = (config: object, events: unknown[], o: object = {}) => ({ id: `y${made++}`, modeId: 'cricket', config, events, createdAt: 1, finished: true, ...o });
  const scatter = { hints: true, throwSigma: 17 };
  it('games without hints have no aim, and none is made up later', () => {
    expect(cricketModel(two)).toBeNull();
    expect(cricketModel({ ...two, ...scatter })).not.toBeNull();
    expect(thrownDarts(session({ ...two, ...scatter }, d('T20')))[0]!.aim).toBeNull();
  });
  it('a suggestion the dart can\'t have been meant for isn\'t an aim; one you named always is', () => {
    const cfg = { ...two, ...scatter };
    const darts = (e: object) => aimedDartsOf(session(cfg, [{ type: 'dart', ...e }])).map((x) => label(x.aim));
    expect(darts({ hit: 'S19', aim: 'T19' })).toEqual(['T19']);
    expect(darts({ hit: 'S7', aim: 'T19' })).toEqual(['T19']); // a near miss counts: leaving those out would flatter you
    expect(darts({ hit: 'S1', aim: 'T20' })).toEqual(['T20']);
    expect(darts({ hit: 'T20', aim: 'T19' })).toEqual([]);
    expect(darts({ hit: 'S20', aim: 'T18' })).toEqual([]); // two numbers apart: you finished the 20 instead
    expect(darts({ hit: 'T20', aim: 'T19', ownAim: true })).toEqual(['T19']);
  });
  it.each([[7, 17], [17, 17], [28, 28]])('someone who always follows the hint is measured right (%i mm)', (sigma, stored) => {
    const m = gaussianModel(sigma);
    const darts: AimedDart[] = [];
    for (let g = 0; darts.length < 3000; g++) {
      const cfg = { ...two, hints: true, throwSigma: stored };
      const events: CricketEvent[] = [];
      let s = cricket.init(cfg);
      while (s.winner === null) {
        const aim = cricketAim(s, m)!.aim;
        const e: CricketEvent = { type: 'dart', aim, hit: label(sampleSegment(m, parseSegment(aim)!, dartRandom(g * 7 + 1, s.current, s.players[s.current]!.darts))) };
        events.push(e);
        s = cricket.apply(s, e);
      }
      darts.push(...aimedDartsOf(session(cfg, events, { id: `honest-${sigma}-${g}` })));
    }
    expect(Math.abs(fitThrowModel(darts).sigma - sigma)).toBeLessThan(1);
  }, 30000);
  it('the computer\'s darts are never yours', () => {
    const s = session({ ...two, bots: { 1: 17 } }, [...d('T20', 'S1', 'S1'), { type: 'dart', hit: 'T19', bot: true }]);
    expect(thrownDarts(s)).toHaveLength(3);
  });
  it('marks per round for every seat, counting a visit that ended early for what it was', () => {
    const s = replay(cricket, two, d('T20', 'T19', 'Miss', 'S20', 'Miss', 'Miss', 'T18'));
    expect(cricket.summary(s)).toMatchObject({ marksPerRound: 6.75, perRound: [6.75, 1] });
  });
});

describe('Phase 40 – bests and rematch', () => {
  const all = d('T20', 'T19', 'T18', 'T17', 'T16', 'T15', 'Bull', 'Bull');
  const alone = (id: string, createdAt: number, extra: CricketEvent[]) => ({ id, modeId: 'cricket', config: { players: ['You'] }, events: [...extra, ...all], createdAt, finished: true });
  it('alone: the fewest darts to close everything', () => {
    expect(newBests([alone('a', 1, d('Miss', 'Miss')), alone('b', 2, [])], 'b')).toMatchObject([{ value: 8, previous: 10, better: 'lower' }]);
  });
  it('against others: marks per round, from your own seat', () => {
    const vs = (id: string, createdAt: number, seat: number, theirs: string) => ({
      id, modeId: 'cricket', config: two, seat, createdAt, finished: true,
      events: d('T20', 'T19', 'T18', theirs, 'Miss', 'Miss', 'T17', 'T16', 'T15', theirs, 'Miss', 'Miss', 'Bull', 'Bull'),
    });
    expect(newBests([vs('a', 1, 1, 'S15'), vs('b', 2, 1, 'D15')], 'b')).toMatchObject([{ value: 1.5, previous: 1, better: 'higher' }]); // the fourth mark on 15 is worth nothing: You have closed it
    expect(newBests([vs('a', 1, 0, 'S15'), alone('b', 2, [])], 'b')).toEqual([]); // not compared with a game alone
  });
  it('rematch: new darts for the computer, the next player starts, your scatter as it is now', () => {
    const o = { strategy: { favouriteDoubles: [16] }, scatter: { throwSigma: 12 }, seed: 9, even: { name: 'Even', sigma: 1 } };
    const c = { players: ['You', 'Computer (Club)'], bots: { 1: 17 }, seed: 1, firstThrow: 1, hints: true, throwSigma: 30, throwSpec: { sx: 1, sy: 1, bx: 0, by: 0 } };
    expect(rematchConfig({ modeId: 'cricket', config: c }, o)).toEqual({ players: c.players, bots: c.bots, hints: true, throwSigma: 12, seed: 9, firstThrow: 0 });
    expect(rematchConfig({ modeId: 'cricket', config: { players: ['You'] } }, o)).toEqual({ players: ['You'], throwSigma: 12 });
  });
});

describe('Phase 40 – Insights and the Session curve agree on the warm-up', () => {
  const DAY = 86_400_000;
  let made = 0; // sessions are remembered by id, so each needs its own
  const practice = (i: number, first: string[], rest: string[]) => ({
    id: `s${made++}`, modeId: 'scoring', config: { aim: 'T20', rounds: null }, createdAt: i * DAY, updatedAt: i * DAY,
    events: [...Array.from({ length: 9 }, (_, k) => first[k % first.length]!), ...Array.from({ length: 21 }, (_, k) => rest[k % rest.length]!)].map((hit) => ({ type: 'dart', hit, aim: 'T20' })),
  });
  const both = (rows: ReturnType<typeof practice>[]) => {
    const ins = computeInsights(rows, { sigma: 17 });
    const curve = sessionCurve(rows, { model, dayOf: (t) => new Date(t).toISOString().slice(0, 10) });
    expect(ins.warmup).toEqual(curve.warmup);
    return { verdict: curve.warmup.verdict, suggested: ins.suggestions.some((s) => s.text === 'Warm up before you count') };
  };
  it('suggests a warm-up only when the curve sees one', () => {
    expect(both([1, 2, 3, 4].map((i) => practice(i, ['S20'], ['T20', 'S20', 'S20'])))).toEqual({ verdict: 'warms-up', suggested: true });
    expect(both([1, 2, 3, 4].map((i) => practice(i, ['T20', 'S20', 'S20'], ['T20', 'S20', 'S20'])))).toEqual({ verdict: 'ready', suggested: false });
    // Two sessions: a raw comparison would already have said so, but it could be chance.
    expect(both([1, 2].map((i) => practice(i, ['S20'], ['T20', 'S20', 'S20'])))).toEqual({ verdict: 'few', suggested: false });
  });
});
