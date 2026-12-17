/**
 * Route-quality benchmark: how often does the engine agree with an established checkout chart?
 * This is a *ratchet*, not a pass/fail spec of every score: the rate may only go up.
 * When it improves, raise `baseline.json` so the gain is locked in.
 */
import { describe, expect, it } from 'vitest';
import { acceptedChartRoutes, canFinish, chartAgreement, chartScores, enumerateRoutes, formatRoute } from '../../src';
import baseline from './baseline.json';

describe('reference checkout chart', () => {
  it('only contains legal 3-dart double-out routes', () => {
    for (const n of chartScores()) {
      for (const r of acceptedChartRoutes(n)) {
        const legal = enumerateRoutes(n, 3).some((x) => x.length === r.length && x.every((s, i) => s === r[i]));
        expect(legal, `${n}: ${formatRoute(r)}`).toBe(true);
      }
    }
  });

  it('covers every finishable score from 2 to 170', () => {
    const finishable = Array.from({ length: 169 }, (_, i) => i + 2).filter((n) => canFinish(n, 3));
    expect(chartScores()).toEqual(finishable);
  });
});

describe('route quality', () => {
  const result = chartAgreement();

  it(`agrees with the chart at least as often as the baseline (${(baseline.chartAgreement * 100).toFixed(1)}%)`, () => {
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    console.info(
      `[route-quality] chart agreement ${pct(result.rate)} (${result.matched}/${result.total}), baseline ${pct(baseline.chartAgreement)}`,
    );
    if (result.rate > baseline.chartAgreement + 0.005) {
      console.info(`[route-quality] improved: raise baseline.json to ${result.rate.toFixed(3)}`);
    }
    expect(result.rate).toBeGreaterThanOrEqual(baseline.chartAgreement - 1e-9);
  });
});
