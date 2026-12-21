/**
 * Phase 21 – compare two periods: scoring average, doubles, checkouts and scatter, each with the change and whether it
 * is more than chance. Doubles and checkouts are judged against what your scatter predicts for the darts you actually
 * threw, so a different mix of finishes or doubles can't fake a change.
 */
import { describe, expect, it } from 'vitest';
import { T, aimPoint, gaussianModel, label, segmentAt } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, checkoutDrill, comparePeriods, finishMap, scoring, type DatedSession } from '@dft/modes';

const model = gaussianModel(15);
const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const at = (day: string, h = 12) => Date.parse(`${day}T${String(h).padStart(2, '0')}:00:00Z`);
const before = { from: '2026-10-01', to: '2026-10-31' };
const after = { from: '2026-11-01', to: '2026-11-30' };
let n = 0;

const dart = (hit: string, aim: string, pos?: { x: number; y: number }) => ({ type: 'dart', hit, aim, ...(pos ? { at: pos } : {}) });

/** A one-visit checkout drill on `score`: `wins` rounds checked out, the rest three misses. */
function drill(day: string, score: number, rounds: number, wins: number, win: [string, string][]): DatedSession {
  const events = [];
  for (let i = 0; i < rounds; i++) {
    if (i < wins) events.push(...win.map(([hit, aim]) => dart(hit, aim)));
    else events.push(...[0, 1, 2].map(() => dart('Miss', win[0]![1])));
  }
  return { id: `d${n++}`, modeId: checkoutDrill.id, createdAt: at(day), updatedAt: at(day), config: { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds, source: { kind: 'fixed', score } }, events };
}

/** Scoring visits at T20 with the given three darts each. */
function scoringSession(day: string, visits: string[][], positions?: { x: number; y: number }[]): DatedSession {
  let k = 0;
  const events = visits.flatMap((v) => v.map((hit) => {
    const p = positions?.[k++];
    return dart(p ? label(segmentAt(p.x, p.y)) : hit, 'T20', p);
  }));
  return { id: `s${n++}`, modeId: scoring.id, createdAt: at(day), updatedAt: at(day), config: { aim: 'T20', rounds: null }, events };
}

const expectedOn = (score: number) => finishMap([], model).find((c) => c.score === score)!.expected!;
const metric = (r: ReturnType<typeof comparePeriods>, key: string) => r.find((m) => m.key === key)!;

describe('Phase 21 – compare two periods', () => {
  it('sees a clear improvement in checkouts and scoring', () => {
    const sessions = [
      drill('2026-10-10', 40, 40, 4, [['D20', 'D20']]),
      drill('2026-11-10', 40, 40, 30, [['D20', 'D20']]),
      scoringSession('2026-10-12', Array.from({ length: 20 }, (_, i) => (i % 2 ? ['S20', 'S1', 'S5'] : ['S20', 'S20', 'S1']))),
      scoringSession('2026-11-12', Array.from({ length: 20 }, (_, i) => (i % 2 ? ['T20', 'S20', 'S20'] : ['T20', 'T20', 'S5']))),
    ];
    const r = comparePeriods(sessions, { before, after, dayOf, model });
    const c = metric(r, 'checkout');
    expect(c.before.n).toBe(40);
    expect(c.after.value).toBeCloseTo(0.75);
    expect(c.verdict).toBe('better');
    const s = metric(r, 'scoring');
    expect(s.after.value!).toBeGreaterThan(s.before.value!);
    expect(s.change!).toBeGreaterThan(50);
    expect(s.verdict).toBe('better');
    expect(metric(r, 'doubles').verdict).toBe('better');
  });

  it('does not call an easier mix of finishes an improvement', () => {
    // Same skill: each period checks out exactly as often as the scatter predicts, but "after" plays easy 40s.
    const e99 = expectedOn(99), e40 = expectedOn(40);
    const sessions = [
      drill('2026-10-10', 99, 60, Math.round(60 * e99), [['T19', 'T19'], ['S10', 'S10'], ['D16', 'D16']]),
      drill('2026-11-10', 40, 60, Math.round(60 * e40), [['D20', 'D20']]),
    ];
    const c = metric(comparePeriods(sessions, { before, after, dayOf, model }), 'checkout');
    expect(c.after.value! - c.before.value!).toBeGreaterThan(0.1); // the raw rate does jump
    expect(c.verdict).toBe('same');
  });

  it('says "few" when either period has too little data', () => {
    const sessions = [drill('2026-10-10', 40, 3, 1, [['D20', 'D20']]), drill('2026-11-10', 40, 40, 30, [['D20', 'D20']])];
    const r = comparePeriods(sessions, { before, after, dayOf, model });
    expect(metric(r, 'checkout').verdict).toBe('few');
    expect(metric(r, 'scoring').verdict).toBe('few');
    expect(metric(r, 'scatter').verdict).toBe('few');
  });

  it('sees a tighter scatter as better', () => {
    const c = aimPoint(T(20));
    const ring = (spread: number) => Array.from({ length: 45 }, (_, i) => {
      const a = (i * 2.399) % (2 * Math.PI), r = spread * (0.3 + ((i * 7) % 10) / 10);
      return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    });
    const visits = Array.from({ length: 15 }, () => ['T20', 'T20', 'T20']);
    const sessions = [scoringSession('2026-10-12', visits, ring(30)), scoringSession('2026-11-12', visits, ring(10))];
    const s = metric(comparePeriods(sessions, { before, after, dayOf, model }), 'scatter');
    expect(s.before.n).toBe(45);
    expect(s.after.value!).toBeLessThan(s.before.value!);
    expect(s.verdict).toBe('better');
  });

  it('assigns sessions by day and ignores simulated sessions', () => {
    const late = { ...drill('2026-10-31', 40, 40, 30, [['D20', 'D20']]), createdAt: at('2026-10-31', 23) };
    const local = (ts: number) => dayOf(ts + 2 * 3_600_000); // two hours ahead of UTC: 23:00 UTC is already 1 November
    const sim = { ...drill('2026-11-05', 40, 40, 40, [['D20', 'D20']]), config: { ...DEFAULT_DRILL_CONFIG, style: 'sim', throwSigma: 15, rounds: 40, source: { kind: 'fixed', score: 40 } } };
    const r = comparePeriods([late, sim], { before, after, dayOf: local, model });
    expect(metric(r, 'checkout').before.n).toBe(0);
    expect(metric(r, 'checkout').after.n).toBe(40);
  });
});
