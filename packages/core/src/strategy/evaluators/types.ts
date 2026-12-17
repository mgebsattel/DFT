import type { OutRule } from '../../rules/x01-rules';
import type { Route } from '../../solver/enumerate';
import type { EvaluatorId, StrategyProfile } from '../profile';

export interface EvalContext {
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly outRule: OutRule;
  readonly profile: StrategyProfile;
}

export interface EvalResult<E = unknown> {
  /** 0 (worst) … 1 (best). */
  readonly score: number;
  /** One-line, human-readable summary of this criterion for this route. */
  readonly detail: string;
  /** Structured evidence the explainer and UI can use. */
  readonly evidence: E;
}

export interface Scored<E = unknown> {
  readonly route: Route;
  readonly result: EvalResult<E>;
}

/**
 * One named criterion for judging a route. Evaluators are pluggable: the heuristic
 * ones here can be joined later by a probabilistic one with the same interface.
 */
export interface Evaluator<E = unknown> {
  readonly id: EvaluatorId;
  readonly label: string;
  evaluate(route: Route, ctx: EvalContext): EvalResult<E>;
  /** Sentence explaining why `better` beats `worse` on this criterion. Only called when it does. */
  explainAdvantage(better: Scored<E>, worse: Scored<E>, ctx: EvalContext): string;
}
