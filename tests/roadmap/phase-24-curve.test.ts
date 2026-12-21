/**
 * Phase 24 – session curve: your hit rate by how far into a practice you are (darts 1–9, 10–30, 31–60 …), against
 * what your scatter predicts for the targets, to see warm-up and tiredness and suggest a session length. Sessions on
 * the same day less than 30 minutes apart count as one sitting.
 */
import { describe, expect, it } from 'vitest';
import { T, gaussianModel } from '@dft/core';
import { CURVE_MIN_DARTS, scoring, sessionCurve, type DatedSession } from '@dft/modes';

const model = gaussianModel(15);
const pT = model.p(T(20), T(20));
const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const MIN = 60_000;
let n = 0;
/** A scoring session at T20 starting at `start`, one dart per `secs` seconds; `hit(i)` says whether dart i hits. */
function session(start: number, darts: number, hit: (i: number) => boolean, secs = 15): DatedSession {
  const events = Array.from({ length: darts }, (_, i) => ({ type: 'dart', hit: hit(i) ? 'T20' : 'S20', aim: 'T20' }));
  return { id: `c${n++}`, modeId: scoring.id, config: { aim: 'T20', rounds: null }, events, createdAt: start, updatedAt: start + darts * secs * 1000 };
}
const day = (d: number, h = 18) => Date.parse(`2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`);

describe('Phase 24 – session curve', () => {
  it('splits your darts by how far into the sitting they were, against prediction', () => {
    const c = sessionCurve([session(day(1), 120, () => true)], { model, dayOf });
    expect(c.sittings).toBe(1);
    expect(c.buckets.map((b) => b.label)).toEqual(['1–9', '10–30', '31–60', '61–100', '101–150', '151+']);
    expect(c.buckets.map((b) => b.darts)).toEqual([9, 21, 30, 40, 20, 0]);
    expect(c.buckets[0]!.rate).toBe(1);
    expect(c.buckets[0]!.expected).toBeCloseTo(pT, 6);
    expect(c.buckets[0]!.residual).toBeCloseTo(1 - pT, 6);
    expect(c.buckets[5]!.rate).toBeNull();
  });

  it('joins sessions less than 30 minutes apart into one sitting', () => {
    const a = session(day(2), 20, () => true); // ends 5 minutes later
    const b = session(day(2) + 15 * MIN, 20, () => false); // 10-minute break: same sitting, darts 21–40
    const later = session(day(2) + 3 * 60 * MIN, 20, () => false); // hours later: a new sitting
    const c = sessionCurve([later, b, a], { model, dayOf });
    expect(c.sittings).toBe(2);
    expect(c.buckets[0]!.darts).toBe(18); // first 9 of both sittings
    expect(c.buckets[1]!.darts).toBe(21 + 11); // 10–30: 21 of the first sitting, 11 of the second
    expect(c.buckets[2]!.darts).toBe(10); // 31–40 of the first sitting
  });

  it('sees a warm-up: the first darts hit less than the next ones', () => {
    const sittings = Array.from({ length: 10 }, (_, i) => session(day(i + 1), 30, (k) => k >= 9 && k % 2 === 0));
    const c = sessionCurve(sittings, { model, dayOf });
    expect(c.warmup.verdict).toBe('warms-up');
    expect(c.warmup.gain!).toBeGreaterThan(0.3);
    const steady = sessionCurve(Array.from({ length: 10 }, (_, i) => session(day(i + 1), 30, (k) => k % 2 === 0)), { model, dayOf });
    expect(steady.warmup.verdict).toBe('ready');
  });

  it('sees tiredness and suggests a session length', () => {
    // 100 darts a sitting: half hit up to dart 60, then one in ten.
    const sittings = Array.from({ length: 6 }, (_, i) => session(day(i + 1), 100, (k) => (k < 60 ? k % 2 === 0 : k % 10 === 0), 12));
    const c = sessionCurve(sittings, { model, dayOf });
    expect(c.tiredness.verdict).toBe('tires');
    expect(c.tiredness.dropFrom).toBe(61);
    expect(c.suggestedDarts).toBe(60);
    expect(c.secondsPerDart).toBeCloseTo(12, 0);
    const holds = sessionCurve(Array.from({ length: 6 }, (_, i) => session(day(i + 1), 100, (k) => k % 2 === 0)), { model, dayOf });
    expect(holds.tiredness.verdict).toBe('holds');
    expect(holds.tiredness.dropFrom).toBeNull();
    expect(holds.suggestedDarts).toBeNull();
    expect(holds.tiredness.upTo).toBe(100);
  });

  it('needs enough darts, filters by period and leaves simulated darts out', () => {
    const c = sessionCurve([session(day(1), 12, () => true)], { model, dayOf });
    expect(c.warmup.verdict).toBe('few');
    expect(c.tiredness.verdict).toBe('few');
    expect(CURVE_MIN_DARTS).toBe(30);
    const p = sessionCurve([session(day(1), 40, () => true), session(day(20), 40, () => true)], { model, dayOf, period: { from: '2026-11-15', to: '2026-11-30' } });
    expect(p.sittings).toBe(1);
    const sim: DatedSession = { id: 'sim', modeId: 'checkout-drill', config: { style: 'sim' }, events: [{ type: 'dart', hit: 'D20', aim: 'D20' }], createdAt: day(1), updatedAt: day(1) };
    expect(sessionCurve([sim], { model, dayOf }).sittings).toBe(0);
  });
});
