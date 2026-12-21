/**
 * Phase 23 – visit and dart breakdown: how your scoring visits spread (26, 41, 60, 100+ …) and how your 1st, 2nd and
 * 3rd darts do, against what your scatter predicts for the targets each dart went at.
 */
import { describe, expect, it } from 'vitest';
import { BULL, T, gaussianModel } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, checkoutDrill, scoring, visitBreakdown, type DatedSession } from '@dft/modes';

const model = gaussianModel(15);
const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const dart = (hit: string, aim: string) => ({ type: 'dart', hit, aim });
let n = 0;
const scoringSession = (visits: [string, string][][], day = '2026-11-10'): DatedSession =>
  ({ id: `s${n++}`, modeId: scoring.id, createdAt: at(day), updatedAt: at(day), config: { aim: 'T20', rounds: null }, events: visits.flat().map(([h, a]) => dart(h, a)) });

const t20 = (hits: string[]): [string, string][] => hits.map((h) => [h, 'T20']);

describe('Phase 23 – visit and dart breakdown', () => {
  it('bands your scoring visits and measures their spread', () => {
    const visits = [
      t20(['S20', 'S1', 'S5']), // 26
      t20(['S20', 'S20', 'S1']), // 41
      t20(['S20', 'S20', 'S20']), // 60
      t20(['T20', 'S20', 'S20']), // 100
      t20(['T20', 'T20', 'S20']), // 140
      t20(['T20', 'T20', 'T20']), // 180
      t20(['S1', 'S5', 'S1']), // 7
      t20(['S20']), // part visit: left out
    ];
    const b = visitBreakdown([scoringSession(visits)], { model, dayOf }).visits!;
    expect(b.n).toBe(7);
    expect(b.bands.map((x) => x.count)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(b.bands.map((x) => x.label)).toEqual(['Under 26', '26–40', '41–59', '60–99', '100–139', '140–179', '180']);
    expect(b.mean).toBeCloseTo((26 + 41 + 60 + 100 + 140 + 180 + 7) / 7);
    expect(b.median).toBe(60);
    expect(b.sd).toBeGreaterThan(50);
  });

  it('gives points by dart of the visit in the scoring trainer', () => {
    const visits = Array.from({ length: 10 }, () => t20(['T20', 'S20', 'S5']));
    const b = visitBreakdown([scoringSession(visits)], { model, dayOf });
    expect(b.pointsByDart).toEqual([60, 20, 5]);
  });

  it('sees a third dart that fades, against what the scatter predicts', () => {
    // 60 visits at T20: dart 1 hits 30 times, dart 3 hits 6 times.
    const visits = Array.from({ length: 60 }, (_, i) => t20([i < 30 ? 'T20' : 'S20', 'S20', i < 6 ? 'T20' : 'S20']));
    const b = visitBreakdown([scoringSession(visits)], { model, dayOf });
    expect(b.byDart.map((d) => d.darts)).toEqual([60, 60, 60]);
    expect(b.byDart[0]!.rate).toBeCloseTo(0.5);
    expect(b.byDart[2]!.rate).toBeCloseTo(0.1);
    expect(b.byDart[0]!.expected).toBeCloseTo(model.p(T(20), T(20)), 6);
    expect(b.fade.verdict).toBe('fades');
    expect(b.fade.z!).toBeLessThan(-1.96);
  });

  it('does not call a harder third target a fade', () => {
    // Every dart hits exactly as often as predicted, but the third dart goes at the bull.
    const pT = model.p(T(20), T(20));
    const pB = model.p(BULL, BULL);
    const k = 200;
    const visits = Array.from({ length: k }, (_, i) => [
      [i < Math.round(k * pT) ? 'T20' : 'S20', 'T20'],
      [i < Math.round(k * pT) ? 'T20' : 'S20', 'T20'],
      [i < Math.round(k * pB) ? 'Bull' : '25', 'Bull'],
    ] as [string, string][]);
    const b = visitBreakdown([scoringSession(visits)], { model, dayOf });
    expect(b.byDart[2]!.rate!).toBeLessThan(b.byDart[0]!.rate! - 0.05); // raw rate does drop
    expect(b.fade.verdict).toBe('steady');
  });

  it('needs enough darts, filters by period, and leaves simulated darts out', () => {
    const few = visitBreakdown([scoringSession([t20(['T20', 'S20', 'S20'])])], { model, dayOf });
    expect(few.fade.verdict).toBe('few');
    const old = scoringSession(Array.from({ length: 20 }, () => t20(['S20', 'S20', 'S20'])), '2026-09-01');
    const sim: DatedSession = {
      id: 'sim', modeId: checkoutDrill.id, createdAt: at('2026-11-10'), updatedAt: at('2026-11-10'),
      config: { ...DEFAULT_DRILL_CONFIG, style: 'sim', throwSigma: 15, rounds: 5, source: { kind: 'fixed', score: 40 } }, events: [dart('D20', 'D20'), dart('D20', 'D20')],
    };
    const b = visitBreakdown([old, sim], { model, dayOf, period: { from: '2026-11-01', to: '2026-11-30' } });
    expect(b.visits).toBeNull();
    expect(b.byDart.every((d) => d.darts === 0)).toBe(true);
    expect(visitBreakdown([old, sim], { model, dayOf }).visits!.n).toBe(20);
  });
});
