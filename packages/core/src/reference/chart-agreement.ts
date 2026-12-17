import { bestRoute, routeShapeKey, type StrategyOptions } from '../strategy/ranker';
import { formatRoute } from '../solver/enumerate';
import { acceptedChartRoutes, chartScores } from './checkout-chart';

export interface ChartMismatch {
  readonly score: number;
  readonly engine: string | null;
  readonly chart: readonly string[];
}

export interface ChartAgreement {
  readonly matched: number;
  readonly total: number;
  /** 0–1 */
  readonly rate: number;
  readonly mismatches: readonly ChartMismatch[];
}

/**
 * How often the engine's recommendation (3 darts, double out) is one of the chart's routes.
 * Setup darts in a different order still count as a match.
 */
export function chartAgreement(o: StrategyOptions = {}, scores: readonly number[] = chartScores()): ChartAgreement {
  const mismatches: ChartMismatch[] = [];
  let matched = 0;
  for (const score of scores) {
    const accepted = acceptedChartRoutes(score);
    const engine = bestRoute(score, 3, { ...o, outRule: 'double' });
    if (engine && accepted.some((r) => routeShapeKey(r) === routeShapeKey(engine))) matched++;
    else mismatches.push({ score, engine: engine ? formatRoute(engine) : null, chart: accepted.map(formatRoute) });
  }
  return { matched, total: scores.length, rate: scores.length ? matched / scores.length : 1, mismatches };
}
