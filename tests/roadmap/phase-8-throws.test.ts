/** Phase 8 – where your darts land: board input in every game, visit totals in X01, throw analysis. */
import { describe, expect, it } from 'vitest';
import { aimPoint, gaussianModel, isVisitScore, parseSegment } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_X01_CONFIG, aimedDartsOf, analyseThrows, summariseChoices, x01Choices, bobs27, cricket, dartsIn, heatGrid, landingsOf, replay, x01, x01Stats,
  type Bobs27Event, type CheckoutDrillConfig, type CricketEvent, type Landing, type X01Config, type X01Event,
} from '@dft/modes';

const at = (x: number, y: number) => ({ x, y });

/** Deterministic normal samples (Box–Muller on a small LCG). */
function normals(seed: number) {
  let s = seed >>> 0;
  const u = () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 2 ** 32;
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

/** `n` darts aimed at `aim`, landing with a bias (bx, by) and a round spread of `sigma` mm. */
function cloud(aim: string, n: number, bx: number, by: number, sigma: number, seed = 7): Landing[] {
  const p = aimPoint(parseSegment(aim)!);
  const g = normals(seed);
  return Array.from({ length: n }, (_, i) => ({
    at: at(p.x + bx + g() * sigma, p.y + by + g() * sigma), hit: aim, aim, dartInVisit: i % 3, modeId: 'test',
  }));
}

describe('Phase 8 – where your darts land', () => {
  it('records board positions in every game, with the aim where it is known', () => {
    const atc = landingsOf({ modeId: 'around-the-clock', config: { ring: 'double', includeBull: true }, events: [
      { type: 'dart', hit: 'D1', at: at(10, 165) }, { type: 'dart', hit: 'S2', at: at(100, 130) },
    ] });
    expect(atc.map((l) => l.aim)).toEqual(['D1', 'D2']);
    const bobs = landingsOf({ modeId: 'bobs-27', config: { includeBull: true }, events: [
      { type: 'dart', hit: 'D1', at: at(50, 160) }, { type: 'dart', hit: 'Miss', at: at(60, 180) }, { type: 'dart', hit: 'S1', at: at(40, 140) },
      { type: 'dart', hit: 'D2', at: at(110, 125) },
    ] });
    expect(bobs.map((l) => l.aim)).toEqual(['D1', 'D1', 'D1', 'D2']);
    expect(bobs.map((l) => l.dartInVisit)).toEqual([0, 1, 2, 0]);
    // Cricket: you choose what to aim at, so the position counts for the heat map but has no aim.
    const cr = landingsOf({ modeId: 'cricket', config: { players: ['You'] }, events: [{ type: 'dart', hit: 'T20', at: at(0, 103) }] });
    expect(cr).toEqual([expect.objectContaining({ aim: null, hit: 'T20' })]);
    // Only your darts in a game with others.
    const two = landingsOf({ modeId: 'cricket', config: { players: ['Ann', 'You'] }, seat: 1, events: [
      ...['S1', 'S1', 'S1'].map((hit) => ({ type: 'dart', hit, at: at(30, 150) })), { type: 'dart', hit: 'S5', at: at(-30, 150) },
    ] });
    expect(two.map((l) => l.hit)).toEqual(['S5']);
  });

  it('stores the aim with each dart; a stored aim wins over the replayed plan', () => {
    const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'board', source: { kind: 'fixed', score: 100 } };
    const darts = aimedDartsOf({ modeId: 'checkout-drill', config, events: [{ type: 'dart', hit: 'S19', aim: 'T19', at: at(-30, 100) }] });
    expect(darts[0]!.aim).toEqual(parseSegment('T19'));
    const plain = aimedDartsOf({ modeId: 'checkout-drill', config, events: [{ type: 'dart', hit: 'S20', at: at(0, 120) }] });
    expect(plain[0]!.aim).toEqual(parseSegment('T20')); // old sessions: the plan shown at the time
  });

  it("plays Bob's 27 dart by dart; old hit-count sessions replay the same", () => {
    const cfg = bobs27.defaultConfig;
    const d = (hit: string): Bobs27Event => ({ type: 'dart', hit });
    const s = replay(bobs27, cfg, [d('D1'), d('S1'), d('D1'), d('Miss')]);
    expect(s.rounds).toEqual([{ target: 1, hits: 2, score: 31 }]);
    expect(s.target).toBe(2);
    expect(s.pending).toEqual(['Miss']);
    expect(replay(bobs27, cfg, [{ type: 'round', hits: 2 } as Bobs27Event]).rounds).toEqual(s.rounds);
    // A hit count can't be mixed into a round you've started dart by dart.
    expect(replay(bobs27, cfg, [d('D1'), { type: 'round', hits: 3 } as Bobs27Event]).rounds).toEqual([]);
    // The bull round counts the bull (50) only, not the 25.
    const bull = replay(bobs27, cfg, [...Array.from({ length: 20 }, (): Bobs27Event => ({ type: 'round', hits: 1 })), d('Bull'), d('25'), d('Miss')]);
    expect(bull.rounds.at(-1)).toMatchObject({ target: 25, hits: 1 });
  });

  it("X01: enter a visit's total instead of three darts", () => {
    const cfg: X01Config = { ...DEFAULT_X01_CONFIG, players: ['You', 'Ben'] };
    const v = (total: number, darts?: 1 | 2 | 3): X01Event => ({ type: 'visit', total, ...(darts ? { darts } : {}) });
    let s = replay(x01, cfg, [v(100)]);
    expect(s.players[0]!.remaining).toBe(401);
    expect(s.current).toBe(1);
    expect(s.visits[0]).toMatchObject({ scored: 100, result: 'done', darts: [] });
    expect(dartsIn(s.visits[0]!)).toBe(3);
    // Impossible totals and mixing with single darts are refused.
    s = replay(x01, cfg, [v(100), { type: 'dart', hit: 'S20' }, v(60)]);
    expect(s.players[1]!.remaining).toBe(481);
    expect(s.visit.darts).toEqual(['S20']);
    for (const bad of [179, 181, -5, 2.5]) expect(replay(x01, cfg, [v(bad)]).visits).toHaveLength(0);
    expect(isVisitScore(180)).toBe(true);
    expect(isVisitScore(163)).toBe(false);

    // Checkout: needs a number of darts that can finish the score.
    const short: X01Config = { ...cfg, startScore: 101, players: ['You'] };
    expect(replay(x01, short, [v(101, 1)]).visits).toHaveLength(0);
    const won = replay(x01, short, [v(101, 2)]);
    expect(won.winner).toBe(0);
    expect(x01.summary(won).average).toBeCloseTo(151.5);
    // Busts: over the score, leaving 1, or entered as a bust.
    const at40: X01Config = { ...cfg, startScore: 140, players: ['You'] };
    for (const e of [v(39), v(41), { type: 'visit', total: 0, bust: true } as X01Event]) {
      const b = replay(x01, at40, [v(100), e]);
      expect(b.players[0]!.remaining).toBe(40);
      expect(b.visits.at(-1)!.result).toBe('bust');
    }
    // Double in: a total can't show whether you got in.
    expect(replay(x01, { ...cfg, inRule: 'double' }, [v(60)]).visits).toHaveLength(0);
  });

  it('keeps X01 stats right with totals and invents no double data', () => {
    const cfg: X01Config = { ...DEFAULT_X01_CONFIG, startScore: 301, players: ['You'] };
    const events: X01Event[] = [100, 100, 60].map((total) => ({ type: 'visit', total }));
    events.push({ type: 'visit', total: 41, darts: 2 });
    const st = x01Stats([{ config: cfg, events }]);
    expect(st.darts).toBe(11);
    expect(st.threeDartAverage).toBeCloseTo((301 / 11) * 3);
    expect(st.first9Average).toBeCloseTo(260 / 3);
    expect(st.legsWon).toBe(1);
    expect(st.dartsAtDouble).toBe(0);
    expect(st.doublesHitRate).toBeNull();
    expect(st.checkoutRate).toBe(0.5); // two visits started on a finish (101, 41), one checked out
  });

  it('analyses your throw: drift, grouping, distance to the aim, across and along the ring', () => {
    // Aimed at T20: 5 mm right and 4 mm low, spread 8 mm.
    const a = analyseThrows(cloud('T20', 600, 5, -4, 8));
    expect(a.aimed).toBe(600);
    expect(a.bias!.x).toBeCloseTo(5, 0);
    expect(a.bias!.y).toBeCloseTo(-4, 0);
    expect(a.drift).toMatch(/low/);
    expect(a.drift).toMatch(/right/);
    expect(a.grouping!).toBeGreaterThan(10); // RMS radius of an 8 mm round spread ≈ 11.3
    expect(a.grouping!).toBeLessThan(12.5);
    expect(a.meanDistance!).toBeGreaterThan(a.grouping! * 0.8);
    expect(a.within20!).toBeGreaterThan(0.7);
    // At the top of the board, "across the ring" is up/down and "along the ring" is left/right (clockwise = right).
    expect(a.across!.mean).toBeCloseTo(-4, 0);
    expect(a.along!.mean).toBeCloseTo(5, 0);
    expect(a.perTarget[0]).toMatchObject({ aim: 'T20', darts: 600 });
    expect(a.perDart.every((d) => d !== null)).toBe(true);

    // On the right side (D6), clockwise is down.
    const d6 = analyseThrows(cloud('D6', 400, 0, -6, 4));
    expect(d6.along!.mean).toBeCloseTo(6, 0);
    expect(d6.across!.mean).toBeCloseTo(0, 0);
    // A tight, centred group shows no drift.
    expect(analyseThrows(cloud('T19', 400, 0, 0, 5)).drift).toBeNull();
    // Darts without an aim (cricket) and big singles don't count towards distance.
    const mixed = analyseThrows([...cloud('S20', 50, 0, 0, 10), { at: at(0, 0), hit: 'Bull', aim: null, dartInVisit: 0, modeId: 'cricket' }]);
    expect(mixed.positioned).toBe(51);
    expect(mixed.aimed).toBe(0);
    expect(mixed.meanDistance).toBeNull();
  });

  it('builds a heat map of where darts land', () => {
    const g = heatGrid(cloud('T20', 300, 0, 0, 6).map((l) => l.at));
    const sum = g.values.reduce((n, v) => n + v, 0);
    expect(sum).toBeCloseTo(1, 5);
    // The hottest cell is near T20 (0, 103).
    const i = g.values.indexOf(g.max);
    const x = -g.extent + (i % g.size + 0.5) * g.cell;
    const y = g.extent - (Math.floor(i / g.size) + 0.5) * g.cell;
    expect(Math.hypot(x, y - 103)).toBeLessThan(8);
    expect(heatGrid([]).max).toBe(0);
  });

  it('cricket ignores positions and plays as before', () => {
    const s = replay(cricket, { players: ['You'] }, [{ type: 'dart', hit: 'T20', at: at(0, 103) } as CricketEvent]);
    expect(s.players[0]!.marks[20]).toBe(3);
  });

  it('prices your own X01 aims against the best aim for your scatter', () => {
    const model = gaussianModel(17);
    const cfg: X01Config = { ...DEFAULT_X01_CONFIG, startScore: 32, players: ['You'] };
    const events: X01Event[] = [
      { type: 'dart', hit: 'S16', aim: 'S20', ownAim: true }, // on 32 with three darts: S20 leaves 12, D16 is best
      { type: 'dart', hit: 'D8', aim: 'D8' },
    ];
    const cs = x01Choices({ modeId: 'x01', config: cfg, events }, model);
    expect(cs).toHaveLength(2);
    expect(cs[0]).toMatchObject({ remaining: 32, dartsLeft: 3, aim: 'S20', best: 'D16', own: true, phase: 'checkout' });
    expect(cs[0]!.lost).toBeGreaterThan(0.05);
    expect(cs[1]).toMatchObject({ remaining: 16, aim: 'D8', best: 'D8', lost: 0, own: false });
    const sum = summariseChoices(cs);
    expect(sum).toMatchObject({ darts: 2, own: 1, differed: 1 });
    expect(sum.lost).toBeCloseTo(cs[0]!.lost);
    expect(sum.byPhase.checkout.darts).toBe(2);
    expect(sum.worst[0]!.aim).toBe('S20');
    // The landing analysis uses the aim you set.
    expect(aimedDartsOf({ modeId: 'x01', config: cfg, events })[0]!.aim).toEqual(parseSegment('S20'));
    // Darts without a stored aim (older games) and computer darts are not priced.
    expect(x01Choices({ modeId: 'x01', config: cfg, events: [{ type: 'dart', hit: 'S16' }] }, model)).toEqual([]);
  });
});

