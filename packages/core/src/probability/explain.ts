import { formatRoute, type Route } from '../solver/enumerate';
import { distinctRanked, rankRoutes, type StrategyOptions } from '../strategy/ranker';
import { checkoutSolver } from './checkout-dp';

export interface ProbabilityExplanation {
  readonly remaining: number;
  readonly dartsLeft: number;
  /** Best routes (re-orderings collapsed), each with P(checkout this visit). */
  readonly routes: readonly { readonly route: Route; readonly p: number }[];
  /** P(checkout) with perfect re-planning after every dart. */
  readonly pBest: number;
  /** "T19 D12 finishes 81 in 23% of visits at this level, T15 D18 in 19%." */
  readonly summary: string;
}

/** Whole percent, or one decimal below 10% so close routes don't look identical. */
const pct = (p: number) => (p < 0.1 ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`);

export function explainProbabilities(remaining: number, dartsLeft = 3, o: StrategyOptions = {}, count = 5): ProbabilityExplanation {
  if (!o.throwModel) throw new Error('explainProbabilities needs a throw model');
  const ranked = distinctRanked(rankRoutes(remaining, dartsLeft, o)).slice(0, count);
  const routes = ranked.map((r) => ({ route: r.route, p: r.p ?? 0 }));
  const pBest = checkoutSolver(o.throwModel, o.outRule ?? 'double').pFinish(remaining, dartsLeft);
  const [a, b] = routes;
  const summary = !a
    ? `${remaining} has no checkout with ${dartsLeft} dart${dartsLeft === 1 ? '' : 's'}.`
    : `${formatRoute(a.route)} finishes ${remaining} in ${pct(a.p)} of visits at this level` +
      (b ? `, ${formatRoute(b.route)} in ${pct(b.p)}.` : '.');
  return { remaining, dartsLeft, routes, pBest, summary };
}
