/** Phase 18 – session cache: each session's darts and X01 aim ratings are worked out once, with identical results. */
import { describe, expect, it } from 'vitest';
import { gaussianModel } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_X01_CONFIG, SESSION_CACHE_VERSION, calibrateSkill, checkoutDrill, clearSessionCache, computeInsights,
  doublesReport, finishMap, oneTwentyOne, scoring, sessionCacheStats, thrownDarts, weeklyTrends, x01, x01Choices, type InsightSession,
} from '@dft/modes';

type S = InsightSession & { updatedAt: number };
const day = (i: number) => Date.parse('2026-11-02T12:00:00Z') + i * 86_400_000;
const darts = (hits: string[], aim: string) => hits.map((hit) => ({ type: 'dart', hit, aim }));

function history(): S[] {
  const out: S[] = [];
  for (let i = 0; i < 12; i++) {
    const t = day(i * 3);
    out.push({ id: `s${i}`, modeId: scoring.id, config: { aim: 'T20', rounds: null }, events: darts(['T20', 'S20', 'S1', 'S5', 'T20', 'S20'].concat(i % 2 ? ['T19'] : []), 'T20'), createdAt: t, updatedAt: t });
    out.push({ id: `d${i}`, modeId: oneTwentyOne.id, config: oneTwentyOne.defaultConfig, events: darts(['T20', 'S11', i % 3 ? 'S25' : 'Bull'], 'Bull'), createdAt: t, updatedAt: t });
    out.push({
      id: `c${i}`, modeId: checkoutDrill.id, createdAt: t, updatedAt: t,
      config: { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: 2, source: { kind: 'fixed', score: 40 } },
      events: [...darts([i % 2 ? 'D20' : 'S20'], 'D20'), ...darts(['D10'], 'D10'), ...darts(['S20', 'D5', 'D10'], 'D20')],
    });
  }
  // Two X01 games between two players: your darts are seat 0's.
  for (const g of [0, 1]) {
    const events = Array.from({ length: 10 }, (_, v) => [...darts(['T20', 'T20', g ? 'S20' : 'T19'], 'T20'), ...darts(['S20', 'S20', 'S20'], 'T20')][v % 6]!);
    out.push({ id: `x${g}`, modeId: x01.id, seat: 0, config: { ...DEFAULT_X01_CONFIG, players: ['You', 'Sam'] }, events, createdAt: day(g), updatedAt: day(g) });
  }
  return out;
}

/** The same sessions without `updatedAt`: never cached. */
const strip = (h: readonly S[]): InsightSession[] => h.map(({ updatedAt: _u, ...s }) => s);
const all = (h: readonly InsightSession[]) => {
  const model = gaussianModel(20);
  const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
  return {
    insights: computeInsights(h, { sigma: 20 }),
    doubles: doublesReport(h, model),
    calibration: calibrateSkill(h),
    map: finishMap(h, model),
    trends: weeklyTrends(h, { today: '2026-12-17', dayOf, model, weeks: 8 }),
  };
};

describe('Phase 18 – session cache', () => {
  it('gives exactly the same results cold, warm and without the cache', () => {
    const h = history();
    clearSessionCache();
    const cold = all(h);
    const warm = all(h);
    expect(warm).toEqual(cold);
    expect(all(strip(h))).toEqual(cold); // sessions without updatedAt are never cached
  });

  it('works out each session once: a second pass only hits the cache', () => {
    const h = history();
    clearSessionCache();
    computeInsights(h, { sigma: 20 });
    const first = sessionCacheStats();
    expect(first.misses).toBeGreaterThan(0);
    computeInsights(h, { sigma: 20 });
    calibrateSkill(h);
    doublesReport(h, gaussianModel(20));
    const second = sessionCacheStats();
    expect(second.misses).toBe(first.misses);
    expect(second.hits).toBeGreaterThan(first.hits);
  });

  it('a changed session is worked out again: a new dart, an undo, another seat, another model', () => {
    clearSessionCache();
    const base: S = { id: 'x', modeId: scoring.id, config: { aim: 'T20', rounds: null }, events: darts(['T20', 'S20'], 'T20'), createdAt: 1, updatedAt: 1 };
    expect(thrownDarts(base)).toHaveLength(2);
    const more = { ...base, events: [...base.events, ...darts(['S5'], 'T20')], updatedAt: 2 };
    expect(thrownDarts(more)).toHaveLength(3);
    const undone = { ...more, events: [...more.events, { type: 'undo' }], updatedAt: 3 };
    expect(thrownDarts(undone)).toHaveLength(2);

    const game: S = {
      id: 'g', modeId: x01.id, config: { ...DEFAULT_X01_CONFIG, players: ['A', 'B'] }, createdAt: 1, updatedAt: 1,
      events: [...darts(['T20', 'T20', 'T20'], 'T20'), ...darts(['S1', 'S1', 'S1'], 'T20')],
    };
    expect(thrownDarts({ ...game, seat: 0 }).map((d) => d.hit)).toEqual(['T20', 'T20', 'T20']);
    expect(thrownDarts({ ...game, seat: 1 }).map((d) => d.hit)).toEqual(['S1', 'S1', 'S1']);

    const before = sessionCacheStats().misses;
    x01Choices(game, gaussianModel(20));
    x01Choices(game, gaussianModel(30));
    expect(sessionCacheStats().misses - before).toBe(2); // one per model
    expect(SESSION_CACHE_VERSION).toBeGreaterThan(0);
  });

  it('cached results cannot be changed by a caller', () => {
    clearSessionCache();
    const s: S = { id: 'f', modeId: scoring.id, config: { aim: 'T20', rounds: null }, events: darts(['T20'], 'T20'), createdAt: 1, updatedAt: 1 };
    expect(Object.isFrozen(thrownDarts(s))).toBe(true);
  });
});
