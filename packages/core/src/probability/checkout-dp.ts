/**
 * P(checkout) by dynamic programming over (remaining, darts left), using a ThrowModel.
 *
 * Each state's value has two parts, both under the same (optimal) aims:
 * - `p`: probability of checking out within this visit.
 * - `v`: what the aims maximise: p plus NEXT_VISIT_WEIGHT × P(checkout next visit) when this visit
 *   doesn't finish (busts fall back to the start score). The small next-visit term breaks the
 *   many near-ties in favour of routes that leave a finish after a miss.
 * Routes are valued by following them while the darts hit and re-planning (optimally) after a miss.
 */
import { ALL_TARGETS, scoreOf, type Segment } from '../board/segment';
import { applyDart, type OutRule } from '../rules/x01-rules';
import { enumerateRoutes, type Route } from '../solver/enumerate';
import type { ThrowModel } from './throw-model';

export const NEXT_VISIT_WEIGHT = 0.25;
/** Highest score the DP plans checkouts for. */
const MAX_SCORE = 180;

export interface StateValue { readonly v: number; readonly p: number; readonly aim: Segment | null }
export interface RouteProbability { readonly route: Route; readonly p: number; readonly v: number }

export interface CheckoutSolver {
  readonly model: ThrowModel;
  readonly outRule: OutRule;
  /** Value of being on `remaining` with `darts` left in a visit that started on `visitStart`. */
  state(remaining: number, darts: number, visitStart?: number): StateValue;
  /** Value of aiming at `aim` from that state and playing best afterwards (phase 20: grading a chosen aim). */
  aimValue(remaining: number, darts: number, visitStart: number, aim: Segment): { v: number; p: number };
  /** P(checkout this visit) with optimal aims and re-planning. */
  pFinish(remaining: number, darts: number): number;
  /** P(checkout this visit) when following `route` while it hits, re-planning after a miss. */
  routeP(route: Route, remaining: number, darts: number): number;
  routeValue(route: Route, remaining: number, darts: number): RouteProbability;
  /** Every route for `remaining`, best value first. */
  rankRoutes(remaining: number, darts: number): readonly RouteProbability[];
}

const solvers = new Map<string, CheckoutSolver>();

export function checkoutSolver(model: ThrowModel, outRule: OutRule = 'double'): CheckoutSolver {
  const key = `${model.id}|${outRule}`;
  const cached = solvers.get(key);
  if (cached) return cached;

  // Pass 1: pure P(checkout with 3 darts) for every score, used as the next-visit value.
  const pOnly = new Map<number, number>();
  const pure = (r: number, d: number): number => {
    if (d <= 0 || r < 2 || r > MAX_SCORE) return 0;
    const k = r * 4 + d;
    const hit = pOnly.get(k);
    if (hit !== undefined) return hit;
    let best = 0;
    for (const aim of ALL_TARGETS) {
      let p = 0;
      for (const o of model.outcomes(aim)) {
        const res = applyDart(r, o.segment, outRule);
        if (res.kind === 'finished') p += o.p;
        else if (res.kind === 'continue') p += o.p * pure(res.remaining, d - 1);
      }
      if (p > best) best = p;
    }
    pOnly.set(k, best);
    return best;
  };
  const nextVisit = (r: number) => pure(r, 3);

  // Pass 2: values within a visit. Keyed by visit start too, because a bust returns there.
  const memo = new Map<string, StateValue>();
  const terminal = (r: number): StateValue => ({ v: NEXT_VISIT_WEIGHT * nextVisit(r), p: 0, aim: null });

  function outcomeValue(r: number, seg: Segment, d: number, start: number): { v: number; p: number } {
    const res = applyDart(r, seg, outRule);
    if (res.kind === 'finished') return { v: 1, p: 1 };
    if (res.kind === 'bust') return terminal(start);
    return state(res.remaining, d - 1, start);
  }

  function aimValue(r: number, d: number, start: number, aim: Segment) {
    let v = 0;
    let p = 0;
    for (const o of model.outcomes(aim)) {
      const x = outcomeValue(r, o.segment, d, start);
      v += o.p * x.v;
      p += o.p * x.p;
    }
    return { v, p };
  }

  function state(r: number, d: number, start = r): StateValue {
    if (d <= 0 || r < 2) return terminal(r);
    const k = `${r}|${d}|${start}`;
    const hit = memo.get(k);
    if (hit) return hit;
    let best: StateValue = terminal(r);
    let bestScore = -1;
    for (const aim of ALL_TARGETS) {
      const x = aimValue(r, d, start, aim);
      // ties: the bigger-scoring aim
      if (x.v > best.v + 1e-12 || (Math.abs(x.v - best.v) <= 1e-12 && scoreOf(aim) > bestScore)) {
        best = { v: x.v, p: x.p, aim };
        bestScore = scoreOf(aim);
      }
    }
    if (memo.size > 200_000) memo.clear();
    memo.set(k, best);
    return best;
  }

  function follow(route: Route, i: number, r: number, d: number, start: number): { v: number; p: number } {
    if (i >= route.length) return terminal(r);
    const aim = route[i]!;
    let v = 0;
    let p = 0;
    for (const o of model.outcomes(aim)) {
      const res = applyDart(r, o.segment, outRule);
      let x: { v: number; p: number };
      if (res.kind === 'finished') x = { v: 1, p: 1 };
      else if (res.kind === 'bust') x = terminal(start);
      else if (o.segment === aim) x = follow(route, i + 1, res.remaining, d - 1, start);
      else x = state(res.remaining, d - 1, start);
      v += o.p * x.v;
      p += o.p * x.p;
    }
    return { v, p };
  }

  const rankCache = new Map<number, readonly RouteProbability[]>();
  const solver: CheckoutSolver = {
    model,
    outRule,
    state,
    aimValue: (r, d, start, aim) => (d <= 0 || r < 2 ? terminal(r) : aimValue(r, d, start, aim)),
    pFinish: (r, d) => state(r, d).p,
    routeP: (route, r, d) => follow(route, 0, r, d, r).p,
    routeValue: (route, r, d) => ({ route, ...follow(route, 0, r, d, r) }),
    rankRoutes(r, d) {
      const k = r * 4 + d;
      const hit = rankCache.get(k);
      if (hit) return hit;
      const list = Object.freeze(
        enumerateRoutes(r, d, outRule).map((route) => solver.routeValue(route, r, d)).sort((a, b) => b.v - a.v),
      );
      rankCache.set(k, list);
      return list;
    },
  };
  if (solvers.size > 16) solvers.clear();
  solvers.set(key, solver);
  return solver;
}
