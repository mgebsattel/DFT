/** Phase 15 – routes from your real doubles: measured hit rates per double feed both strategy engines. */
import { describe, expect, it } from 'vitest';
import { STANDARD_PROFILE, bestRoute, customProfile, explain, formatRoute, gaussianModel, parseSegment, personalModel, rankRoutes, throwModelFor } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, checkoutDrill, doubleRatios, doublesReport, replay, scoring, strategyFrom, type DrillEvent, type StoredSession } from '@dft/modes';

const ratios = { 20: 0.6, 16: 1.4 };
const route = (r: ReturnType<typeof bestRoute>) => (r ? formatRoute(r) : null);

describe('Phase 15 – a model with your doubles', () => {
  it('scales the chance of hitting each measured double, and nothing else', () => {
    const base = gaussianModel(17);
    const m = personalModel(base, ratios);
    const D16 = parseSegment('D16')!, D20 = parseSegment('D20')!, T20 = parseSegment('T20')!;
    expect(m.p(D16, D16)).toBeCloseTo(base.p(D16, D16) * 1.4, 6);
    expect(m.p(D20, D20)).toBeCloseTo(base.p(D20, D20) * 0.6, 6);
    expect(m.outcomes(D16).reduce((n, o) => n + o.p, 0)).toBeCloseTo(1, 6);
    expect(m.outcomes(T20)).toBe(base.outcomes(T20));
    expect(m.id).not.toBe(base.id); // its own cache key
    expect(personalModel(base, {})).toBe(base);
  });
});

describe('Phase 15 – routes', () => {
  it('without measured doubles every ranking is exactly as before', () => {
    const empty = customProfile({ name: 'You', doubleRatios: {} });
    for (let n = 2; n <= 170; n++) for (const d of [1, 2, 3]) {
      expect(rankRoutes(n, d, { profile: empty }).map((r) => formatRoute(r.route))).toEqual(rankRoutes(n, d).map((r) => formatRoute(r.route)));
    }
    expect(STANDARD_PROFILE.weights['your-doubles']).toBe(0);
  });

  it('skill engine: weak D20, strong D16 → 40 goes S8 D16', () => {
    const base = gaussianModel(17);
    expect(route(bestRoute(40, 3, { throwModel: base }))).toBe('D20');
    expect(route(bestRoute(40, 3, { throwModel: personalModel(base, ratios), profile: customProfile({ doubleRatios: ratios }) }))).toBe('S8 D16');
  });

  it('standard engine: a gentle nudge toward the doubles you hit (56 → T8 D16, 40 stays D20)', () => {
    const you = { profile: customProfile({ doubleRatios: ratios }) };
    expect(route(bestRoute(56, 3))).toBe('S16 D20');
    expect(route(bestRoute(56, 3, you))).toBe('T8 D16');
    expect(route(bestRoute(40, 3, you))).toBe('D20');
    let changed = 0;
    for (let n = 2; n <= 170; n++) if (route(bestRoute(n, 3)) !== route(bestRoute(n, 3, you))) changed++;
    expect(changed).toBeGreaterThan(5);
    expect(changed).toBeLessThan(30); // a nudge, not a new chart
  });

  it('says why when your doubles decided it', () => {
    const e = explain(56, 3, { profile: customProfile({ doubleRatios: ratios }) });
    expect(e.reasons.map((r) => r.text).join(' ')).toMatch(/your scatter predicts/);
  });
});

describe('Phase 15 – from your darts to ratios', () => {
  // An endless scoring session: every dart counts, whatever it was aimed at.
  const atDouble = (d: string, n: number, hits: number): StoredSession => ({
    modeId: scoring.id, config: { aim: d, rounds: null },
    events: Array.from({ length: n }, (_, i) => ({ type: 'dart', hit: i < hits ? d : `S${d.slice(1)}`, aim: d })),
  });

  it('needs 15 darts, pulls toward 1, stays within 0.6–1.6 in steps of 0.05', () => {
    const model = gaussianModel(17);
    const asPredicted = Math.round(200 * model.p(parseSegment('D1')!, parseSegment('D1')!));
    const r = doubleRatios(doublesReport([atDouble('D16', 60, 24), atDouble('D10', 40, 1), atDouble('D5', 10, 0), atDouble('D1', 200, asPredicted)], model));
    expect(r[16]).toBeGreaterThan(1.2);
    expect(r[16]).toBeLessThanOrEqual(1.6);
    expect(r[10]).toBeLessThan(0.8);
    expect(r[10]).toBeGreaterThanOrEqual(0.6);
    expect(r[5]).toBeUndefined(); // too few darts
    expect(r[1]).toBeUndefined(); // as predicted: no entry
    for (const v of Object.values(r)) expect(Math.round(v * 20) / 20).toBe(v);
  });

  it('a session keeps the ratios it started with, so replays grade the same', () => {
    const cfg = { ...DEFAULT_DRILL_CONFIG, style: 'quiz' as const, rounds: 1, source: { kind: 'fixed' as const, score: 56 }, doubleRatios: ratios };
    const s = replay(checkoutDrill, cfg, [{ type: 'answer', route: ['T8', 'D16'] } as DrillEvent]);
    expect(s.history[0]!.outcome).toBe('correct'); // T8 D16 is the recommended route with these ratios
    const opts = strategyFrom(cfg);
    expect(opts.profile?.doubleRatios).toEqual(ratios);
    expect(throwModelFor({ throwSigma: 17, doubleRatios: ratios })!.id).toMatch(/\|d:16=1.4,20=0.6$/);
  });
});
