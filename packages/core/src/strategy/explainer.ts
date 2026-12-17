import type { Segment } from '../board/segment';
import { applyDart, type DartResult } from '../rules/x01-rules';
import type { Route } from '../solver/enumerate';
import { HEURISTIC_EVALUATORS } from './evaluators/heuristics';
import type { EvalContext, Evaluator } from './evaluators/types';
import type { EvaluatorId } from './profile';
import { bestRoute, contextFor, distinctRanked, rankRoutes, routeShapeKey, type RankedRoute, type StrategyOptions } from './ranker';
import { explainProbabilities, type ProbabilityExplanation } from '../probability/explain';
import { missBranches, type MissBranch } from './simulate';

export interface Reason {
  readonly evaluatorId: EvaluatorId;
  /** Weighted points the better route gains on this criterion. */
  readonly advantage: number;
  readonly text: string;
}

export interface MissTreeBranch extends MissBranch {
  /** Best route from the leave: this visit if darts remain, otherwise next visit (3 darts). */
  readonly replan: Route | null;
  readonly replanIsNextVisit: boolean;
}

export interface Explanation {
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly ctx: EvalContext;
  readonly recommended: RankedRoute | null;
  /** Next-best routes, re-orderings of the recommended darts removed. */
  readonly alternatives: readonly RankedRoute[];
  /** Why the recommendation beats the closest alternative (1–3 reasons). */
  readonly reasons: readonly Reason[];
  /** What happens after each typical miss of each dart of the recommended route. */
  readonly missTree: readonly MissTreeBranch[];
  /** How many legal routes exist in total. */
  readonly routeCount: number;
  /** With a throw model: P(checkout) per route and a one-line summary. */
  readonly probability?: ProbabilityExplanation;
  /** With a throw model: what the standard (chart-like) strategy would play, if different. */
  readonly standardRoute?: Route | null;
}

/**
 * Why `better` ranks above `worse`: the criteria with the biggest weighted difference,
 * each explained by its own evaluator. Reasons come straight out of the scores, so they
 * can never contradict the ranking.
 */
export function compareRoutes(
  better: RankedRoute,
  worse: RankedRoute,
  ctx: EvalContext,
  max = 3,
  evaluators: readonly Evaluator[] = HEURISTIC_EVALUATORS,
): Reason[] {
  const byId = new Map(evaluators.map((e) => [e.id, e]));
  const reasons: Reason[] = [];
  better.breakdown.forEach((b, i) => {
    const w = worse.breakdown[i]!;
    const advantage = b.weighted - w.weighted;
    if (advantage <= 1e-9) return;
    const e = byId.get(b.id)!;
    reasons.push({
      evaluatorId: b.id,
      advantage,
      text: e.explainAdvantage({ route: better.route, result: b.result }, { route: worse.route, result: w.result }, ctx),
    });
  });
  return reasons.sort((a, b) => b.advantage - a.advantage).slice(0, max);
}

export function missTree(route: Route, ctx: EvalContext, o: StrategyOptions = {}): MissTreeBranch[] {
  return missBranches(route, ctx.remaining, ctx.dartsLeft, ctx.outRule).map((b) => {
    if (b.result === 'finished' || b.result === 'bust' || b.result === 'no-finish') {
      return { ...b, replan: null, replanIsNextVisit: false };
    }
    const nextVisit = b.result === 'next-visit-finish';
    return { ...b, replan: bestRoute(b.leave, nextVisit ? 3 : b.dartsLeftAfter, o), replanIsNextVisit: nextVisit };
  });
}

export function explain(remaining: number, dartsLeft = 3, o: StrategyOptions = {}, alternatives = 5): Explanation {
  const ctx = contextFor(remaining, dartsLeft, o);
  const ranked = rankRoutes(remaining, dartsLeft, o);
  const distinct = distinctRanked(ranked);
  const recommended = distinct[0] ?? null;
  const alts = distinct.slice(1, 1 + alternatives);
  return {
    remaining,
    dartsLeft,
    ctx,
    recommended,
    alternatives: alts,
    reasons: recommended && alts[0] ? compareRoutes(recommended, alts[0], ctx, 3, o.evaluators) : [],
    missTree: recommended ? missTree(recommended.route, ctx, o) : [],
    routeCount: ranked.length,
    ...(o.throwModel && recommended
      ? (() => {
          const std = bestRoute(remaining, dartsLeft, { ...o, throwModel: undefined });
          return {
            probability: explainProbabilities(remaining, dartsLeft, o),
            standardRoute: std && routeShapeKey(std) !== routeShapeKey(recommended.route) ? std : null,
          };
        })()
      : {}),
  };
}

/** Where a user-chosen route stands, and why the recommendation beats it. */
export interface RouteVerdict {
  readonly legal: boolean;
  /** 1 = the recommendation (or a re-ordering of it with the same score). Null if illegal. */
  readonly rank: number | null;
  readonly isRecommended: boolean;
  readonly scored: RankedRoute | null;
  readonly recommended: RankedRoute | null;
  readonly reasons: readonly Reason[];
  readonly routeCount: number;
}

export function judgeRoute(route: Route, remaining: number, dartsLeft = 3, o: StrategyOptions = {}): RouteVerdict {
  const ctx = contextFor(remaining, dartsLeft, o);
  const ranked = rankRoutes(remaining, dartsLeft, o);
  const recommended = ranked[0] ?? null;
  const idx = ranked.findIndex((r) => r.route.length === route.length && r.route.every((s, i) => s === route[i]));
  if (idx < 0) {
    return { legal: false, rank: null, isRecommended: false, scored: null, recommended, reasons: [], routeCount: ranked.length };
  }
  const scored = ranked[idx]!;
  const isRecommended = !!recommended && scored.total >= recommended.total - 1e-9;
  const rank = isRecommended ? 1 : ranked.filter((r) => r.total > scored.total + 1e-9).length + 1;
  const reasons = isRecommended || !recommended ? [] : compareRoutes(recommended, scored, ctx, 3, o.evaluators);
  return { legal: true, rank, isRecommended, scored, recommended, reasons, routeCount: ranked.length };
}

/**
 * Weighted-score gap that costs all credit: two extra darts at the standard weights (fewest darts 5 × ½ each).
 * A route that needs one dart more than the best keeps about half; a slightly worse double, nearly all.
 */
export const CREDIT_SCALE = 5;

/**
 * How good a named route is, 0–1: 1 for the recommendation (or one just as good), 0 for one that doesn't
 * check out, in between by how close it comes. With a throw model: its value relative to the best route
 * (the chance to finish, plus a little for the next visit); otherwise by the weighted-score gap.
 */
export function routeCredit(v: RouteVerdict): number {
  if (!v.legal || !v.scored || !v.recommended) return 0;
  if (v.isRecommended) return 1;
  const best = v.recommended.pValue, mine = v.scored.pValue;
  const raw = best !== undefined && mine !== undefined
    ? (best > 0 ? mine / best : 1)
    : 1 - (v.recommended.total - v.scored.total) / CREDIT_SCALE;
  return Math.round(Math.max(0, Math.min(1, raw)) * 100) / 100;
}

/** Throw one dart during a visit and get the new situation, re-planned. */
export interface DartStep {
  readonly thrown: Segment;
  readonly result: DartResult;
  readonly dartsLeft: number;
  /** Present while the visit continues and darts remain. */
  readonly next: Explanation | null;
}

export function throwDart(remaining: number, dartsLeft: number, thrown: Segment, o: StrategyOptions = {}): DartStep {
  const result = applyDart(remaining, thrown, o.outRule ?? 'double');
  const left = dartsLeft - 1;
  const next = result.kind === 'continue' && left > 0 ? explain(result.remaining, left, o) : null;
  return { thrown, result, dartsLeft: left, next };
}

