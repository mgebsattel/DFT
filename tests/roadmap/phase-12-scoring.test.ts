/** Phase 12 – scoring trainer: visits at a treble, your average, and where to aim for your scatter. */
import { describe, expect, it } from 'vitest';
import { bestScoringAims, expectedPoints, gaussianModel, parseSegment } from '@dft/core';
import { MODE_REGISTRY, computeInsights, doublesReport, replay, scoring, thrownDarts, trainingPlan, type ScoringEvent } from '@dft/modes';

const darts = (aim: string, ...hits: string[]): ScoringEvent[] => hits.map((hit) => ({ type: 'dart', hit, aim }));

describe('Phase 12 – where to aim', () => {
  it('expected points per dart: a tight thrower scores most at T20', () => {
    const tight = gaussianModel(5);
    expect(bestScoringAims(tight)[0]!.aim).toBe('T20');
    expect(expectedPoints(parseSegment('T20')!, tight)).toBeGreaterThan(40);
  });

  it('with more scatter, T19 overtakes T20, and wider still the lower left of the board wins', () => {
    const mid = bestScoringAims(gaussianModel(17));
    expect(mid[0]!.aim).toBe('T19');
    expect(mid.find((a) => a.aim === 'T20')!.perVisit).toBeLessThan(mid[0]!.perVisit);
    expect(bestScoringAims(gaussianModel(50))[0]!.aim).not.toMatch(/^T(20|19)$/);
  });
});

describe('Phase 12 – the scoring trainer', () => {
  it('is a mode you can play', () => {
    expect(MODE_REGISTRY.find((m) => m.id === 'scoring')).toMatchObject({ status: 'available', phase: 12 });
  });

  it('adds up visits: average from darts, 100+, 140+ and 180, treble and number hits per aim', () => {
    const s = replay(scoring, { aim: 'T20', rounds: 3 }, [
      ...darts('T20', 'T20', 'T20', 'T20'), // 180
      ...darts('T20', 'T20', 'S20', 'S1'), // 81
      ...darts('T19', 'T19', 'S19', 'T19'), // 133: switched to T19 (bed blocked)
    ]);
    expect(scoring.isFinished(s)).toBe(true);
    const sum = scoring.summary(s);
    expect(sum.rounds).toBe(3);
    expect(sum.average).toBeCloseTo((180 + 81 + 133) / 3, 5);
    expect(sum).toMatchObject({ tons: 2, tonForties: 1, maxes: 1, highest: 180 });
    expect(sum.trebleRate).toBeCloseTo(6 / 9, 5);
    expect(sum.numberRate).toBeCloseTo(8 / 9, 5);
    expect(s.byAim).toEqual({ T20: { darts: 6, trebles: 4, number: 5 }, T19: { darts: 3, trebles: 2, number: 3 } });
  });

  it('a partial last visit doesn\'t skew the average; endless sessions end with "end"', () => {
    let s = replay(scoring, { aim: 'T20', rounds: null }, [...darts('T20', 'T20', 'T20', 'T20'), ...darts('T20', 'S20')]);
    expect(scoring.isFinished(s)).toBe(false);
    expect(scoring.summary(s).average).toBeCloseTo((180 + 20) / 4 * 3, 5);
    expect(s.visits.at(-1)!.darts).toHaveLength(1);
    s = scoring.apply(s, { type: 'end' });
    expect(scoring.isFinished(s)).toBe(true);
  });

  it('its darts count for your scatter and Insights, with the aim of each dart', () => {
    const session = { modeId: 'scoring', config: { aim: 'T20', rounds: 1 }, events: [...darts('T20', 'S5', 'T20'), ...darts('T19', 'S7')] };
    expect(thrownDarts(session).map((d) => [d.aim, d.hit, d.dartInVisit])).toEqual([['T20', 'S5', 0], ['T20', 'T20', 1], ['T19', 'S7', 2]]);
    const ins = computeInsights([{ ...session, id: 'a', createdAt: 0 }], { sigma: 17 });
    expect(ins.targets.find((t) => t.aim === 'T20')).toMatchObject({ darts: 2, hits: 1 });
  });
});

describe('Phase 12 – scoring in the training plan', () => {
  const base = { doubles: doublesReport([], gaussianModel(17)), finishes: {}, ladderHighs: [], date: '2026-12-18' };

  it('aims where your scatter scores most and asks you to beat your recent average', () => {
    const aims = bestScoringAims(gaussianModel(17));
    const item = trainingPlan({ ...base, scoring: { aims, averages: [41.2, 47.9, 44.5] } }).items.find((i) => i.id === 'scoring')!;
    expect(item.start).toEqual({ modeId: 'scoring', config: { aim: 'T19', rounds: 10 } });
    expect(item.title).toMatch(/T19/);
    expect(item.why).toMatch(/47\.9/); // your best of the recent sessions: the number to beat
    expect(item.why).toMatch(/59\.0/); // what a player with your scatter averages there
  });

  it('without sessions it says what to expect instead', () => {
    const item = trainingPlan({ ...base, scoring: { aims: bestScoringAims(gaussianModel(5)), averages: [] } }).items.find((i) => i.id === 'scoring')!;
    expect(item.start).toMatchObject({ config: { aim: 'T20' } });
    expect(item.why).toMatch(/per visit/);
  });
});

