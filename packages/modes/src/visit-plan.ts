/**
 * The plan for the rest of a visit (phase 38): what to aim at now and what explains it. Every finishing mode builds its
 * suggestion here, so "Why?" always explains the plan on screen. The first aim is stored with each dart as the default
 * aim: changing what this returns changes what your scatter and doubles are measured from.
 */
import { LEG_MAX_SCORE, adviseLeg, adviseSetup, bestRoute, canFinish, label, type LegAdvice, type SetupAdvice, type StrategyOptions } from '@dft/core';

export type VisitPlan =
  /** A finish with the darts in hand: `explain` tells why this route. */
  | { readonly kind: 'checkout'; readonly route: readonly string[] }
  /** No finish: fewest visits to the end of the leg for your scatter. */
  | { readonly kind: 'leg'; readonly route: readonly string[]; readonly advice: LegAdvice }
  /** No finish: the best leave for the next visit. */
  | { readonly kind: 'setup'; readonly route: readonly string[]; readonly advice: SetupAdvice };

export interface PlanSituation {
  readonly remaining: number;
  readonly dartsLeft: number;
  /** The score at the start of the visit (a bust goes back to it). */
  readonly visitStart: number;
  /** Another visit follows, so the rest of the leg counts. */
  readonly more: boolean;
}

export function planFor(o: StrategyOptions, s: PlanSituation): VisitPlan {
  const route = canFinish(s.remaining, s.dartsLeft, o.outRule ?? 'double') ? bestRoute(s.remaining, s.dartsLeft, o) : null;
  if (route) return { kind: 'checkout', route: route.map(label) };
  if (s.more && o.throwModel && s.visitStart <= LEG_MAX_SCORE) {
    const advice = adviseLeg(s.remaining, s.dartsLeft, o, s.visitStart);
    return { kind: 'leg', route: advice.aims.map(label), advice };
  }
  return setupPlan(adviseSetup(s.remaining, s.dartsLeft, o));
}

export const setupPlan = (advice: SetupAdvice): VisitPlan => ({ kind: 'setup', route: advice.aims.map(label), advice });
