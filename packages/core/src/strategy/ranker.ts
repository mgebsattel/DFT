import { scoreOf } from '../board/segment';
import type { OutRule } from '../rules/x01-rules';
import { enumerateRoutes, formatRoute, type Route } from '../solver/enumerate';
import { HEURISTIC_EVALUATORS } from './evaluators/heuristics';
import type { EvalContext, EvalResult, Evaluator } from './evaluators/types';
import { STANDARD_PROFILE, type EvaluatorId, type StrategyProfile } from './profile';
import { checkoutSolver } from '../probability/checkout-dp';
import type { ThrowModel } from '../probability/throw-model';

export interface CriterionScore {
  readonly id: EvaluatorId;
  readonly label: string;
  readonly score: number;
  readonly weight: number;
  readonly weighted: number;
  readonly result: EvalResult;
}

export interface RankedRoute {
  readonly route: Route;
  readonly total: number;
  readonly breakdown: readonly CriterionScore[];
  /** With a throw model: P(checkout this visit) following this route (re-planning after a miss). */
  readonly p?: number;
  /** With a throw model: the value the probabilistic engine ranks by (p + a little for the next visit). */
  readonly pValue?: number;
}

export interface StrategyOptions {
  outRule?: OutRule;
  profile?: StrategyProfile;
  evaluators?: readonly Evaluator[];
  /** Rank by P(checkout) for this throw model instead of the heuristic weights (phase 4). */
  throwModel?: ThrowModel;
}

/**
 * Routes whose probabilistic value is within this fraction of the best count as equally good;
 * among them the heuristic strategy (chart-like, favourite doubles) picks.
 */
export const PROBABILITY_TIE = 0.02;

export function contextFor(remaining: number, dartsLeft: number, o: StrategyOptions = {}): EvalContext {
  return { remaining, dartsLeft, outRule: o.outRule ?? 'double', profile: o.profile ?? STANDARD_PROFILE };
}

/** Score one route on every criterion. */
export function scoreRoute(route: Route, ctx: EvalContext, evaluators: readonly Evaluator[] = HEURISTIC_EVALUATORS): RankedRoute {
  let total = 0;
  const breakdown = evaluators.map((e): CriterionScore => {
    const result = e.evaluate(route, ctx);
    const weight = ctx.profile.weights[e.id] ?? 0;
    const weighted = weight * result.score;
    total += weighted;
    return { id: e.id, label: e.label, score: result.score, weight, weighted, result };
  });
  return { route, total, breakdown };
}

const rankCache = new Map<string, readonly RankedRoute[]>();
/** Enough for every score × darts × out rule of a couple of profiles; bounded so profile changes can't grow memory forever. */
const RANK_CACHE_LIMIT = 2000;

/**
 * All routes for `remaining` with `dartsLeft` darts, best first.
 * Ties break toward fewer darts, then the higher-scoring first dart, then alphabetically,
 * so the result is deterministic.
 */
export function rankRoutes(remaining: number, dartsLeft: number, o: StrategyOptions = {}): readonly RankedRoute[] {
  const ctx = contextFor(remaining, dartsLeft, o);
  const evaluators = o.evaluators ?? HEURISTIC_EVALUATORS;
  const cacheable = !o.evaluators;
  const key = `${remaining}|${dartsLeft}|${ctx.outRule}|${JSON.stringify(ctx.profile)}|${o.throwModel?.id ?? ''}`;
  if (cacheable) {
    const hit = rankCache.get(key);
    if (hit) return hit;
  }
  const ranked = enumerateRoutes(remaining, dartsLeft, ctx.outRule)
    .map((r) => scoreRoute(r, ctx, evaluators))
    .sort(
      (a, b) =>
        b.total - a.total ||
        a.route.length - b.route.length ||
        scoreOf(b.route[0]!) - scoreOf(a.route[0]!) || // same darts in another order: big scoring dart first
        formatRoute(a.route).localeCompare(formatRoute(b.route)),
    );
  const frozen = Object.freeze(o.throwModel ? byProbability(ranked, remaining, dartsLeft, o.throwModel, ctx.outRule) : ranked);
  if (cacheable) {
    if (rankCache.size >= RANK_CACHE_LIMIT) rankCache.delete(rankCache.keys().next().value!); // drop the oldest entry
    rankCache.set(key, frozen);
  }
  return frozen;
}

/** The recommended route, or null if there's no checkout with these darts. */
export function bestRoute(remaining: number, dartsLeft: number, o: StrategyOptions = {}): Route | null {
  return rankRoutes(remaining, dartsLeft, o)[0]?.route ?? null;
}

/** Same targets regardless of setup-dart order (T20 S10 D16 ≈ S10 T20 D16). */
export function routeShapeKey(r: Route): string {
  const setup = r.slice(0, -1).map((s) => `${s.ring}${s.number ?? ''}`).sort().join(',');
  const fin = r[r.length - 1]!;
  return `${setup}|${fin.ring}${fin.number ?? ''}`;
}

/** Ranked routes with re-orderings of the same darts collapsed to their best ordering. */
export function distinctRanked(ranked: readonly RankedRoute[]): RankedRoute[] {
  const seen = new Set<string>();
  return ranked.filter((r) => {
    const k = routeShapeKey(r.route);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Re-rank heuristic results by P(checkout); near-ties keep the heuristic order. */
function byProbability(ranked: readonly RankedRoute[], remaining: number, dartsLeft: number, model: ThrowModel, outRule: OutRule): RankedRoute[] {
  const solver = checkoutSolver(model, outRule);
  const withP = ranked.map((r, i) => {
    const pr = solver.routeValue(r.route, remaining, dartsLeft);
    return { r: { ...r, p: pr.p, pValue: pr.v }, i };
  });
  const top = Math.max(...withP.map((x) => x.r.pValue));
  const band = top * (1 - PROBABILITY_TIE);
  return withP
    .sort((a, b) => {
      const ta = a.r.pValue >= band;
      const tb = b.r.pValue >= band;
      if (ta && tb) return a.i - b.i; // both near the top: heuristic order
      if (ta !== tb) return ta ? -1 : 1;
      return b.r.pValue - a.r.pValue || a.i - b.i;
    })
    .map((x) => x.r);
}
