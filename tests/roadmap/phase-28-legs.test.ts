/**
 * Phase 28 – your X01 legs: first-9 average against the rest of the leg (do you start strongly or need time to
 * settle?), and darts at the double per leg you win, with how that changes over time.
 */
import { describe, expect, it } from 'vitest';
import { LEG_MIN_LEGS, legReport, x01, x01Stats, type DatedSession, type X01Config } from '@dft/modes';

const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const day = (i: number) => dayOf(Date.parse('2026-10-01T12:00:00Z') + i * 86_400_000);
let n = 0;
function leg(start: number, events: unknown[], o: { day?: string; out?: X01Config['outRule']; players?: string[]; seat?: number } = {}): DatedSession {
  const config: X01Config = { startScore: start, inRule: 'straight', outRule: o.out ?? 'double', players: o.players ?? ['You'], legsToWinSet: 1, setsToWin: 1, hints: false };
  const d = at(o.day ?? '2026-11-10');
  return { id: `l${n++}`, modeId: x01.id, config, events, createdAt: d, updatedAt: d, ...(o.seat !== undefined ? { seat: o.seat } : {}) };
}
const darts = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit }));
const V100 = ['T20', 'S20', 'S20'];
const V60 = ['S20', 'S20', 'S20'];
const V45 = ['S20', 'S20', 'S5'];

describe('Phase 28 – your legs', () => {
  it('sees a strong start: first 9 against your later scoring darts, leg by leg', () => {
    // 701: three visits of 100, then scoring visits of 60 and 45 while still above 170.
    const legs = Array.from({ length: 12 }, (_, i) => leg(701, darts(...V100, ...V100, ...V100, ...V60, ...V45, ...V60), { day: day(i) }));
    const r = legReport(legs, { dayOf });
    expect(r.first9.average).toBeCloseTo(100, 6);
    expect(r.first9.later).toBeCloseTo(55, 6);
    expect(r.first9.fullAverage).toBeCloseTo((300 + 165) / 18 * 3, 6);
    expect(r.first9.legs).toBe(12);
    expect(r.first9.compared).toEqual({ first9: 100, later: 55, whole: 77.5 });
    expect(r.first9.verdict).toBe('strong-start');
  });

  it('sees a slow start, a steady one, and says when there are too few legs', () => {
    const slow = Array.from({ length: 12 }, (_, i) => leg(701, darts(...V45, ...V45, ...V60, ...V100, ...V100, ...V60), { day: day(i) }));
    expect(legReport(slow, { dayOf }).first9.verdict).toBe('slow-start');
    const steady = Array.from({ length: 12 }, (_, i) => leg(701, darts(...(i % 2 ? V60 : V45), ...V60, ...V45, ...V60, ...(i % 2 ? V45 : V60), ...V45), { day: day(i) }));
    expect(legReport(steady, { dayOf }).first9.verdict).toBe('steady');
    const few = legReport(slow.slice(0, LEG_MIN_LEGS - 1), { dayOf }).first9;
    expect(few.verdict).toBe('few');
    expect(few.average).toBeCloseTo(50, 6);
  });

  it('shows the same gap in its averages as in its verdict', () => {
    // Legs with different numbers of later scoring darts: per-leg means keep first 9 − later equal to the mean difference.
    const legs = Array.from({ length: 12 }, (_, i) => leg(1001, darts(...V100, ...V100, ...V100, ...V60, ...(i % 3 ? [] : [...V45, ...V45, ...V45])), { day: day(i) }));
    const f = legReport(legs, { dayOf }).first9;
    expect(f.compared!.first9 - f.compared!.later).toBeCloseTo(f.diff!, 9);
    expect(f.later).toBe(f.compared!.later);
  });

  it('leaves visits on a finish out of the later scoring darts', () => {
    // 401: first 9 = 300, then 101 left: no scoring visit above 170 after the first 9.
    const r = legReport([leg(401, darts(...V100, ...V100, ...V100, 'S20', 'S1', 'MISS'))], { dayOf });
    expect(r.first9.later).toBeNull();
    expect(r.first9.compared).toBeNull();
    expect(r.first9.legs).toBe(0);
  });

  it('agrees with the X01 dashboard on the first-9 average', () => {
    const legs = [
      leg(501, darts(...V100, ...V60, 'T20', 'S20')),
      leg(501, [{ type: 'visit', total: 81 }, ...darts(...V100, 'T20', 'T20', 'T20')]),
      leg(701, darts(...V45, ...V100)),
    ];
    const s = x01Stats(legs.map((l) => ({ config: l.config as X01Config, events: l.events })));
    expect(legReport(legs, { dayOf }).first9.average).toBeCloseTo(s.first9Average!, 9);
  });

  it('counts darts at the double per leg you win', () => {
    const r = legReport([
      leg(40, darts('S20', 'D10')), // 40, 20: two darts at a double
      leg(40, darts('D20')), // one
      leg(40, darts('S20', 'MISS', 'D10')), // three
      leg(80, darts('S20', 'S20', 'MISS', 'D20')), // 80 and 60 aren't one-dart finishes: then 40, 40 → two
    ], { dayOf });
    expect(r.doubles.won).toBe(4);
    expect(r.doubles.perLeg).toBeCloseTo((2 + 1 + 3 + 2) / 4, 9);
    expect(r.doubles.spread.map((b) => [b.label, b.legs])).toEqual([['1', 1], ['2', 2], ['3', 1], ['4–6', 0], ['7+', 0]]);
  });

  it('only counts your seat, leaves out total-entered finishes and other out rules, and notes legs not won', () => {
    const r = legReport([
      leg(40, darts('MISS', 'MISS', 'MISS', 'D20'), { players: ['Them', 'You'], seat: 1 }), // their misses, your one dart
      leg(40, [{ type: 'visit', total: 40, darts: 2 }]), // a total: single darts unknown
      leg(40, darts('S20', 'S20'), { out: 'straight' }), // straight out: no doubles
      leg(40, darts('MISS', 'D5', 'MISS')), // reached a double, not checked out (yet)
    ], { dayOf });
    expect(r.doubles.won).toBe(1);
    expect(r.doubles.perLeg).toBe(1);
    expect(r.doubles.excluded).toBe(1);
    expect(r.doubles.notWon).toEqual({ legs: 1, darts: 3 });
  });

  it('follows darts at the double week by week and says whether recent legs need fewer', () => {
    const slow = Array.from({ length: 10 }, (_, i) => leg(40, darts('MISS', 'MISS', 'MISS', 'MISS', ...(i % 2 ? ['MISS'] : []), 'D20'), { day: day(i) }));
    const quick = Array.from({ length: 10 }, (_, i) => leg(40, darts(...(i % 2 ? ['MISS'] : []), 'D20'), { day: day(40 + i) }));
    const r = legReport([...quick, ...slow], { dayOf });
    expect(r.doubles.weeks[0]!.week <= r.doubles.weeks.at(-1)!.week).toBe(true);
    expect(r.doubles.weeks.reduce((a, w) => a + w.legs, 0)).toBe(20);
    expect(r.doubles.weeks[0]!.perLeg!).toBeGreaterThan(4);
    expect(r.doubles.weeks.at(-1)!.perLeg!).toBeLessThan(2);
    expect(r.doubles.change.verdict).toBe('better');
    expect(r.doubles.change.earlier).toBeCloseTo(5.5, 9);
    expect(r.doubles.change.recent).toBeCloseTo(1.5, 9);
    expect(legReport(slow, { dayOf }).doubles.change.verdict).toBe('few');
  });
});
