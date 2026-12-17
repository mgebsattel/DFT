/** Phase 17 – trends: one point per week for training days, scoring, doubles, checkouts and the 121 ladder. */
import { describe, expect, it } from 'vitest';
import { gaussianModel } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, MIN_TREND_DARTS, MIN_TREND_VISITS, checkoutDrill, oneTwentyOne, scoring, weeklyTrends, type DatedSession } from '@dft/modes';

const model = gaussianModel(17);
const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const today = '2026-12-17'; // a Thursday: this week starts Monday 14 Dec
let n = 0;
const session = (day: string, s: Omit<DatedSession, 'id' | 'createdAt'>): DatedSession => ({ id: `s${n++}`, createdAt: at(day), ...s });

const scoringSession = (day: string, visits: number) => session(day, {
  modeId: scoring.id, config: { aim: 'T20', rounds: null },
  events: Array.from({ length: visits * 3 }, () => ({ type: 'dart', hit: 'S20', aim: 'T20' })),
});
const doublesSession = (day: string, darts: number, hits: number) => session(day, {
  modeId: scoring.id, config: { aim: 'D16', rounds: null },
  events: Array.from({ length: darts }, (_, i) => ({ type: 'dart', hit: i < hits ? 'D16' : 'S16', aim: 'D16' })),
});
const boardDrill = (day: string, visits: number, checkouts: number) => session(day, {
  modeId: checkoutDrill.id, config: { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: visits, source: { kind: 'fixed', score: 40 } },
  events: Array.from({ length: visits }, (_, i) => (i < checkouts ? [{ type: 'dart', hit: 'D20' }] : [{ type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }])).flat(),
});

describe('Phase 17 – weekly trends', () => {
  it('has one entry per week, oldest first, ending this week; weeks without darts are empty, not left out', () => {
    const t = weeklyTrends([scoringSession('2026-11-18', 10)], { today, dayOf, model, weeks: 6 });
    expect(t.map((w) => w.week)).toEqual(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']);
    expect(t[1]!.days).toBe(1);
    expect(t[2]).toMatchObject({ days: 0, sessions: [], scoring: null, doubles: null, checkout: null, ladder: null });
  });

  it('scoring: the scoring-trainer average once a week has enough darts', () => {
    const t = weeklyTrends([scoringSession('2026-12-15', 10), scoringSession('2026-12-08', 3)], { today, dayOf, model, weeks: 2 });
    expect(t[1]!.scoring).toEqual({ average: 60, darts: 30 });
    expect(9).toBeLessThan(MIN_TREND_DARTS);
    expect(t[0]!.scoring).toEqual({ average: null, darts: 9 }); // too few darts for a point
  });

  it('doubles: hit rate on darts aimed at doubles, from every mode', () => {
    const t = weeklyTrends([doublesSession('2026-12-15', 40, 10)], { today, dayOf, model, weeks: 1 });
    expect(t[0]!.doubles).toEqual({ rate: 0.25, darts: 40 });
  });

  it('checkouts: one-visit checkout rate, with what your scatter predicts for the same finishes', () => {
    const t = weeklyTrends([boardDrill('2026-12-15', 10, 4), boardDrill('2026-12-08', MIN_TREND_VISITS - 1, 1)], { today, dayOf, model, weeks: 2 });
    expect(t[1]!.checkout).toMatchObject({ visits: 10, checkouts: 4, rate: 0.4 });
    expect(t[1]!.checkout!.expected).toBeGreaterThan(0.35);
    expect(t[1]!.checkout!.expected).toBeLessThan(0.45);
    expect(t[0]!.checkout!.rate).toBeNull(); // too few visits
  });

  it('121: the highest target checked out that week; every session and training day is listed', () => {
    const ladder = session('2026-12-16', {
      modeId: oneTwentyOne.id, config: oneTwentyOne.defaultConfig,
      // T20 S11 Bull checks out 121; the session ends on 122.
      events: [{ type: 'dart', hit: 'T20' }, { type: 'dart', hit: 'S11' }, { type: 'dart', hit: 'Bull' }, { type: 'end' }],
    });
    const s = scoringSession('2026-12-15', 10);
    const t = weeklyTrends([ladder, s], { today, dayOf, model, weeks: 1 });
    expect(t[0]!.ladder).toBe(121);
    expect(t[0]!.days).toBe(2);
    expect([...t[0]!.sessions].sort()).toEqual([ladder.id, s.id].sort());
  });
});
