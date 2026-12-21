/**
 * Phase 25 – CSV export: your darts and sessions as spreadsheets for your own analysis. One row per dart (aim, hit,
 * points, what your scatter predicts, where it landed) and one row per session.
 */
import { describe, expect, it } from 'vitest';
import { T, gaussianModel } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, dartsCsv, scoring, sessionsCsv, toCsv, type DatedSession } from '@dft/modes';

const model = gaussianModel(15);
const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const timeOf = (ts: number) => new Date(ts).toISOString().slice(11, 16);
const start = Date.parse('2026-11-10T18:00:00Z');
const scoringSession: DatedSession = {
  id: 'sc', modeId: scoring.id, config: { aim: 'T20', rounds: null }, createdAt: start, updatedAt: start + 4 * 60_000,
  events: [
    { type: 'dart', hit: 'T20', aim: 'T20', at: { x: 1.5, y: 103 } },
    { type: 'dart', hit: 'S1', aim: 'T20' },
    { type: 'dart', hit: 'S20', aim: 'T20' },
    { type: 'dart', hit: 'S5', aim: 'T20' },
  ],
};
const lines = (csv: string) => csv.trimEnd().split('\r\n');
const cells = (line: string) => line.split(',');

describe('Phase 25 – CSV export', () => {
  it('writes CSV that spreadsheets read: quotes, commas, line breaks and empty cells', () => {
    expect(toCsv([['a', 'b,c', 'say "hi"'], [1, null, 'two\nlines'], [true, 0.5, undefined]]))
      .toBe('a,"b,c","say ""hi"""\r\n1,,"two\nlines"\r\n1,0.5,\r\n');
  });

  it('writes one row per dart with aim, hit, points, prediction and landing spot', () => {
    const rows = lines(dartsCsv([scoringSession], { model, dayOf, timeOf }));
    expect(cells(rows[0]!)).toEqual(['session', 'date', 'time', 'mode', 'dart', 'visit', 'dart_in_visit', 'aim', 'hit', 'on_target', 'points', 'predicted', 'x_mm', 'y_mm']);
    expect(rows).toHaveLength(5);
    const first = cells(rows[1]!);
    expect(first.slice(0, 11)).toEqual(['sc', '2026-11-10', '18:00', 'Scoring trainer', '1', '1', '1', 'T20', 'T20', '1', '60']);
    expect(Number(first[11])).toBeCloseTo(model.p(T(20), T(20)), 3);
    expect(first.slice(12)).toEqual(['1.5', '103']);
    expect(cells(rows[2]!).slice(4, 11)).toEqual(['2', '1', '2', 'T20', 'S1', '0', '1']);
    expect(cells(rows[2]!).slice(12)).toEqual(['', '']);
    expect(cells(rows[4]!).slice(4, 7)).toEqual(['4', '2', '1']); // the fourth dart opens visit 2
  });

  it('leaves out darts that were never thrown (quiz) or simulated, and can add a profile column', () => {
    const quiz: DatedSession = { id: 'q', modeId: 'checkout-drill', config: { ...DEFAULT_DRILL_CONFIG, style: 'quiz' }, events: [{ type: 'answer', route: ['D20'] }], createdAt: start - 1000 };
    const sim: DatedSession = { id: 'sim', modeId: 'checkout-drill', config: { ...DEFAULT_DRILL_CONFIG, style: 'sim' }, events: [{ type: 'dart', hit: 'D20', aim: 'D20' }], createdAt: start - 500 };
    const rows = lines(dartsCsv([scoringSession, quiz, sim], { model, dayOf, timeOf, profileOf: () => 'Max' }));
    expect(cells(rows[0]!)[0]).toBe('profile');
    expect(rows).toHaveLength(5);
    expect(rows.slice(1).every((r) => r.startsWith('Max,sc,'))).toBe(true);
  });

  it('writes one row per session with darts, hit rate, length and a result', () => {
    const quiz: DatedSession = { id: 'q', modeId: 'checkout-drill', config: { ...DEFAULT_DRILL_CONFIG, style: 'quiz' }, events: [], createdAt: start + 3_600_000, finished: true };
    const rows = lines(sessionsCsv([quiz, scoringSession], { model, dayOf, timeOf, describe: (s) => (s.id === 'q' ? 'Quiz, 41–100' : 'Scoring T20'), result: (s) => (s.id === 'q' ? '3/10' : 'Ø 86.0') }));
    expect(cells(rows[0]!)).toEqual(['session', 'date', 'time', 'mode', 'description', 'finished', 'minutes', 'darts', 'aimed', 'on_target', 'hit_rate', 'predicted', 'result']);
    expect(rows).toHaveLength(3);
    const sc = cells(rows[1]!); // oldest first
    expect(sc.slice(0, 11)).toEqual(['sc', '2026-11-10', '18:00', 'Scoring trainer', 'Scoring T20', '0', '4', '4', '4', '1', '0.25']);
    expect(Number(sc[11])).toBeCloseTo(model.p(T(20), T(20)), 3);
    expect(sc[12]).toBe('Ø 86.0');
    expect(rows[2]).toBe('q,2026-11-10,19:00,Checkout trainer,"Quiz, 41–100",1,,0,0,0,,,3/10');
  });
});
