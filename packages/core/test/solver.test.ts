import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ALL_TARGETS, BULL, T,
  applyDart, bogeyNumbers, canFinish, enumerateRoutes, finishPool, maxCheckout, minDartsToFinish,
  pickFinish, scoreOf, type OutRule, type Route,
} from '../src';

/** Naive reference: every sequence of 1–3 targets, kept if it checks out legally. */
function bruteForceCounts(outRule: OutRule): Map<number, number> {
  const counts = new Map<number, number>();
  const visit = (start: number, seq: Route): boolean => {
    let rem = start;
    for (let i = 0; i < seq.length; i++) {
      const r = applyDart(rem, seq[i]!, outRule);
      if (r.kind === 'finished') return i === seq.length - 1;
      if (r.kind === 'bust') return false;
      rem = r.remaining;
    }
    return false;
  };
  const add = (seq: Route) => {
    const total = seq.reduce((s, t) => s + scoreOf(t), 0);
    if (visit(total, seq)) counts.set(total, (counts.get(total) ?? 0) + 1);
  };
  for (const a of ALL_TARGETS) {
    add([a]);
    for (const b of ALL_TARGETS) {
      add([a, b]);
      for (const c of ALL_TARGETS) add([a, b, c]);
    }
  }
  return counts;
}

describe.each<OutRule>(['double', 'master'])('enumerateRoutes (%s out)', (outRule) => {
  it('every route is legal, checks out exactly and fits the darts', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 180 }), fc.integer({ min: 1, max: 3 }), (n, darts) => {
        for (const route of enumerateRoutes(n, darts, outRule)) {
          expect(route.length).toBeLessThanOrEqual(darts);
          let rem = n;
          route.forEach((t, i) => {
            const r = applyDart(rem, t, outRule);
            if (i === route.length - 1) expect(r.kind).toBe('finished');
            else {
              expect(r.kind).toBe('continue');
              if (r.kind === 'continue') rem = r.remaining;
            }
          });
        }
      }),
      { numRuns: 200 },
    );
  });

  it('finds exactly the routes a brute-force search finds', () => {
    const reference = bruteForceCounts(outRule);
    for (let n = 2; n <= 180; n++) {
      expect(enumerateRoutes(n, 3, outRule).length, `score ${n}`).toBe(reference.get(n) ?? 0);
    }
  });

  it('agrees with minDartsToFinish', () => {
    for (let n = 2; n <= 180; n++) {
      const shortest = Math.min(...enumerateRoutes(n, 3, outRule).map((r) => r.length), Infinity);
      expect(minDartsToFinish(n, outRule), `score ${n}`).toBe(shortest);
    }
  });
});

describe('derived checkout facts (double out)', () => {
  it('max checkouts are 170 / 110 / 50', () => {
    expect(maxCheckout('double', 3)).toBe(170);
    expect(maxCheckout('double', 2)).toBe(110);
    expect(maxCheckout('double', 1)).toBe(50);
  });

  it('bogey numbers are 159, 162, 163, 165, 166, 168, 169', () => {
    expect(bogeyNumbers('double')).toEqual([159, 162, 163, 165, 166, 168, 169]);
  });

  it('170 has a single route: T20 T20 Bull', () => {
    expect(enumerateRoutes(170, 3)).toEqual([[T(20), T(20), BULL]]);
  });

  it('1 is never finishable on a double', () => {
    expect(canFinish(1, 3, 'double')).toBe(false);
    expect(enumerateRoutes(1, 3)).toEqual([]);
  });
});

describe('picking finishes', () => {
  it('stays in range and skips bogeys by default', () => {
    const pool = finishPool({ min: 150, max: 170 });
    expect(pool).not.toContain(159);
    expect(pool).toContain(170);
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const n = pickFinish({ min: 41, max: 100 }, rng);
      expect(n).toBeGreaterThanOrEqual(41);
      expect(n).toBeLessThanOrEqual(100);
    }
  });

  it('respects the darts available', () => {
    expect(finishPool({ min: 2, max: 170, dartsLeft: 1 }).at(-1)).toBe(50);
    expect(finishPool({ min: 100, max: 170, dartsLeft: 2 }).at(-1)).toBe(110);
  });

  it('can include bogeys on request', () => {
    expect(finishPool({ min: 159, max: 159, excludeBogeys: false })).toEqual([159]);
    expect(() => pickFinish({ min: 169, max: 169 })).toThrow();
  });
});
