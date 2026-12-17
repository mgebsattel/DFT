/** Phase 0 – core spike: the darts engine works and explains itself. */
import { describe, expect, it } from 'vitest';
import { D, S, T, bestRoute, bogeyNumbers, explain, formatRoute, judgeRoute, maxCheckout, throwDart } from '@dft/core';

describe('Phase 0 – core engine', () => {
  it('recommends a checkout route for any finishable score', () => {
    expect(formatRoute(bestRoute(100, 3)!)).toBe('T20 D20');
  });

  it('explains why the recommended route beats the alternatives', () => {
    const e = explain(81);
    expect(e.reasons.length).toBeGreaterThan(0);
    expect(e.alternatives.length).toBeGreaterThan(0);
  });

  it('re-plans after every dart', () => {
    expect(formatRoute(throwDart(81, 3, S(19)).next!.recommended!.route)).toBe('T10 D16');
  });

  it('judges a route the player chose', () => {
    expect(judgeRoute([T(19), D(12)], 81).isRecommended).toBe(true);
  });

  it('derives max checkouts and bogey numbers instead of hardcoding them', () => {
    expect(maxCheckout()).toBe(170);
    expect(bogeyNumbers()).toHaveLength(7);
  });
});
