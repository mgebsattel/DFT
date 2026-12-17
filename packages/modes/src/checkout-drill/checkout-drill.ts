import {
  throwModelFor, type ThrowSpec,
  STANDARD_PROFILE, bestRoute, customProfile, explain, finishPool, judgeRoute, label, parseSegment,
  LEG_MAX_SCORE, adviseLeg, adviseSetup, applyDart, canFinish, routeCredit, type EvaluatorId, type Explanation, type OutRule, type Route, type Segment, type StrategyOptions,
} from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';
import { nextRandom } from '../rng';

export type FinishSource =
  | { readonly kind: 'random'; readonly min: number; readonly max: number; readonly excludeBogeys: boolean }
  | { readonly kind: 'fixed'; readonly score: number }
  /**
   * Weakest first: random in a range, but each finish is drawn in proportion to its weight
   * (see `weaknessWeights`). Weights are frozen into the config at session start, so replaying
   * the session always gives the same finishes. Finishes missing from `weights` count as 1.
   */
  | {
      readonly kind: 'weighted';
      readonly min: number;
      readonly max: number;
      readonly excludeBogeys: boolean;
      readonly weights: Readonly<Record<number, number>>;
    };

export interface CheckoutDrillConfig {
  readonly source: FinishSource;
  /** quiz: name the route you'd take · board: enter the darts you actually throw. */
  readonly style: 'quiz' | 'board';
  readonly dartsPerVisit: 1 | 2 | 3;
  /**
   * Visits allowed per finish (board style only; default 1). 2 or 3 visits of 3 darts make a 6- or 9-dart
   * finish: after a visit without checkout you continue from what is left, after a bust from the visit's start.
   */
  readonly visits?: 1 | 2 | 3;
  readonly outRule: OutRule;
  /** Number of finishes in the session, or null for an open-ended session. */
  readonly rounds: number | null;
  readonly seed: number;
  readonly favouriteDoubles: readonly number[];
  /** The player's own criterion weights (overrides of the standard profile), if any. */
  readonly weights?: Readonly<Partial<Record<EvaluatorId, number>>>;
  /** Scatter in mm: rank routes by P(checkout) for this player (phase 4). Absent = standard strategy. */
  readonly throwSigma?: number;
  /** Elliptical scatter with bias (phase 6), preferred over throwSigma when set. */
  readonly throwSpec?: ThrowSpec;
  /** Your measured doubles (phase 15): hit rate ÷ predicted, per double; copied in at the start so replays stay put. */
  readonly doubleRatios?: Readonly<Record<number, number>>;
}

/** The strategy fields every mode stores in its config. */
export type StrategyFields = Pick<CheckoutDrillConfig, 'outRule' | 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec' | 'doubleRatios'>;

/** Strategy options from a session's stored strategy (one place for every mode, so they can't disagree). */
export function strategyFrom(c: Omit<StrategyFields, 'favouriteDoubles'> & { favouriteDoubles?: readonly number[] }): StrategyOptions {
  const ratios = c.doubleRatios && Object.keys(c.doubleRatios).length ? c.doubleRatios : null;
  const custom = (c.favouriteDoubles?.length ?? 0) > 0 || (c.weights && Object.keys(c.weights).length) || ratios;
  const model = throwModelFor({ ...(c.throwSigma !== undefined ? { throwSigma: c.throwSigma } : {}), ...(c.throwSpec ? { throwSpec: c.throwSpec } : {}), doubleRatios: ratios });
  return {
    outRule: c.outRule,
    profile: custom ? customProfile({ name: 'You', favouriteDoubles: c.favouriteDoubles ?? [], ...(c.weights ? { weights: c.weights } : {}), doubleRatios: ratios }) : STANDARD_PROFILE,
    ...(model ? { throwModel: model } : {}),
  };
}

/** Darts and routes are stored as labels ("T20", "D16", "Bull") so events serialise as plain JSON. */
export type DrillEvent =
  | { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number }; /** What you aimed at when it was thrown (phase 8). */ readonly aim?: string }
  | { readonly type: 'answer'; readonly route: readonly string[] }
  | { readonly type: 'skip' }
  | { readonly type: 'undo' };

export type RoundOutcome =
  | 'checked-out' // board: finished within the visit
  | 'bust' // board
  | 'not-finished' // board: darts ran out
  | 'correct' // quiz: named the recommended route
  | 'legal' // quiz: a working route, but not the recommended one
  | 'illegal' // quiz: the route doesn't check out
  | 'skipped';

export interface RoundRecord {
  readonly score: number;
  readonly outcome: RoundOutcome;
  readonly thrown: readonly string[];
  readonly answer: readonly string[] | null;
  readonly recommended: readonly string[] | null;
  /** Quiz only: rank of the named route among all legal routes (1 = recommended). */
  readonly rank: number | null;
  /** Quiz: how good the named route is, 0–1 (1 = the recommendation, 0 = doesn't check out); see routeCredit. */
  readonly credit?: number;
  /** Board only: what was left when the visit ended without a checkout. */
  readonly leave: number | null;
  /** Board, multi-visit finishes: visits used (1 when absent). */
  readonly visits?: number;
}

/** A round's share of a point: board = checked out or not; quiz = the named route's credit. */
export function roundCredit(r: RoundRecord): number {
  if (r.outcome === 'checked-out' || r.outcome === 'correct') return 1;
  return r.outcome === 'legal' ? r.credit ?? 0 : 0;
}

export interface CurrentRound {
  readonly score: number;
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly thrown: readonly string[];
  /** Multi-visit finishes: the visit being thrown (1-based) and the score it started on. */
  readonly visit?: number;
  readonly visitStart?: number;
}

/** Visits per finish this config allows (quiz is always one visit). */
export const visitsPerFinish = (c: CheckoutDrillConfig): number => (c.style === 'board' ? c.visits ?? 1 : 1);

export interface CheckoutDrillState {
  readonly config: CheckoutDrillConfig;
  readonly rng: number;
  readonly history: readonly RoundRecord[];
  readonly current: CurrentRound | null;
}

export const DEFAULT_DRILL_CONFIG: CheckoutDrillConfig = Object.freeze({
  source: Object.freeze({ kind: 'random', min: 41, max: 100, excludeBogeys: true }),
  style: 'quiz',
  dartsPerVisit: 3,
  outRule: 'double',
  rounds: 10,
  seed: 1,
  favouriteDoubles: Object.freeze([]),
}) as CheckoutDrillConfig;

/** Strategy for a config with the drill's strategy fields (also used by 121). */
export function strategyOptions(config: StrategyFields): StrategyOptions {
  return strategyFrom(config);
}

const labels = (r: Route | null): readonly string[] | null => (r ? r.map(label) : null);

function startRound(state: CheckoutDrillState): CheckoutDrillState {
  const { config } = state;
  if (config.rounds !== null && state.history.length >= config.rounds) return { ...state, current: null };
  let score: number;
  let rng = state.rng;
  if (config.source.kind === 'fixed') score = config.source.score;
  else {
    const pool = finishPool({ ...config.source, dartsLeft: config.dartsPerVisit, outRule: config.outRule, visits: visitsPerFinish(config) });
    if (pool.length === 0) throw new RangeError(`No finishes between ${config.source.min} and ${config.source.max}`);
    const r = nextRandom(rng);
    rng = r.state;
    score = config.source.kind === 'weighted' ? pickWeighted(pool, config.source.weights, r.value) : pool[Math.floor(r.value * pool.length)]!;
  }
  const multi = visitsPerFinish(config) > 1 ? { visit: 1, visitStart: score } : {};
  return { ...state, rng, current: { score, remaining: score, dartsLeft: config.dartsPerVisit, thrown: [], ...multi } };
}

function pickWeighted(pool: readonly number[], weights: Readonly<Record<number, number>>, u: number): number {
  const w = pool.map((n) => Math.max(0, weights[n] ?? 1));
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return pool[Math.floor(u * pool.length)]!;
  let x = u * total;
  for (let i = 0; i < pool.length; i++) {
    x -= w[i]!;
    if (x < 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

function finishRound(state: CheckoutDrillState, record: RoundRecord): CheckoutDrillState {
  return startRound({ ...state, history: [...state.history, record], current: null });
}

function recommendedFor(state: CheckoutDrillState, score: number): readonly string[] | null {
  return labels(bestRoute(score, state.config.dartsPerVisit, strategyOptions(state.config)));
}

export interface CheckoutDrillSummary extends ModeSummary {
  /** Board style: average darts used per checkout. */
  readonly averageDarts: number | null;
  readonly byScore: Readonly<Record<number, { attempts: number; successes: number }>>;
}

export type CheckoutDrill = Omit<GameMode<CheckoutDrillConfig, CheckoutDrillState, DrillEvent>, 'summary'> & {
  summary(state: CheckoutDrillState): CheckoutDrillSummary;
  /** Recommended route from the current situation (re-planned after every dart), as labels. */
  plan(state: CheckoutDrillState): readonly string[] | null;
  /** Full explanation of the current situation, for the "Why?" panel. */
  explainCurrent(state: CheckoutDrillState): Explanation | null;
};

export const checkoutDrill: CheckoutDrill = {
  id: 'checkout-drill',
  name: 'Checkout trainer',

  init(config) {
    return startRound({ config, rng: config.seed >>> 0, history: [], current: null });
  },

  apply(state, event) {
    const cur = state.current;
    if (!cur) return state;
    const cfg = state.config;
    const opts = strategyOptions(cfg);

    switch (event.type) {
      case 'skip':
        return finishRound(state, {
          score: cur.score, outcome: 'skipped', thrown: cur.thrown, answer: null,
          recommended: recommendedFor(state, cur.score), rank: null, leave: null,
        });

      case 'answer': {
        if (cfg.style !== 'quiz') return state;
        const route = event.route.map(parseSegment);
        const recommended = recommendedFor(state, cur.score);
        if (route.some((s) => s === null)) {
          return finishRound(state, { score: cur.score, outcome: 'illegal', thrown: [], answer: [...event.route], recommended, rank: null, leave: null });
        }
        const v = judgeRoute(route as Segment[], cur.score, cfg.dartsPerVisit, opts);
        const outcome: RoundOutcome = !v.legal ? 'illegal' : v.isRecommended ? 'correct' : 'legal';
        return finishRound(state, { score: cur.score, outcome, thrown: [], answer: [...event.route], recommended, rank: v.rank, credit: routeCredit(v), leave: null });
      }

      case 'dart': {
        if (cfg.style !== 'board') return state;
        const seg = parseSegment(event.hit);
        if (!seg) return state;
        const result = applyDart(cur.remaining, seg, cfg.outRule);
        const dartsLeft = cur.dartsLeft - 1;
        const thrown = [...cur.thrown, label(seg)];
        const allowed = visitsPerFinish(cfg);
        const visit = cur.visit ?? 1;
        const visitStart = cur.visitStart ?? cur.score;
        const base = {
          score: cur.score, thrown, answer: null, recommended: recommendedFor(state, cur.score), rank: null,
          ...(allowed > 1 ? { visits: visit } : {}),
        };
        if (result.kind === 'finished') return finishRound(state, { ...base, outcome: 'checked-out', leave: null });
        const visitOver = result.kind === 'bust' || dartsLeft === 0;
        if (visitOver && visit < allowed) {
          // Next visit: from what is left, or from this visit's start after a bust.
          const next = result.kind === 'bust' ? visitStart : result.remaining;
          return { ...state, current: { ...cur, remaining: next, dartsLeft: cfg.dartsPerVisit, thrown, visit: visit + 1, visitStart: next } };
        }
        if (result.kind === 'bust') return finishRound(state, { ...base, outcome: 'bust', leave: visitStart });
        if (dartsLeft === 0) return finishRound(state, { ...base, outcome: 'not-finished', leave: result.remaining });
        return { ...state, current: { ...cur, remaining: result.remaining, dartsLeft, thrown } };
      }

      default:
        return state;
    }
  },

  isFinished(state) {
    return state.current === null;
  },

  summary(state) {
    const played = state.history.filter((r) => r.outcome !== 'skipped');
    const success = (r: RoundRecord) => r.outcome === 'checked-out' || r.outcome === 'correct';
    const successes = played.filter(success).length;
    // Quiz rate: a nearly-as-good route earns most of the point (roundCredit), not nothing.
    const points = played.reduce((s, r) => s + roundCredit(r), 0);
    const checkouts = played.filter((r) => r.outcome === 'checked-out');
    const byScore: Record<number, { attempts: number; successes: number }> = {};
    for (const r of played) {
      const e = (byScore[r.score] ??= { attempts: 0, successes: 0 });
      e.attempts++;
      e.successes += roundCredit(r);
    }
    return {
      rounds: played.length,
      successes,
      successRate: played.length ? points / played.length : null,
      points,
      averageDarts: checkouts.length ? checkouts.reduce((s, r) => s + r.thrown.length, 0) / checkouts.length : null,
      byScore,
    };
  },

  plan(state) {
    const cur = state.current;
    if (!cur) return null;
    const o = strategyOptions(state.config);
    const route = bestRoute(cur.remaining, cur.dartsLeft, o);
    if (route) return labels(route);
    // Multi-visit finish with visits to come: set up the next visit (leg engine with a skill model).
    if ((cur.visit ?? 1) < visitsPerFinish(state.config)) {
      if (o.throwModel && cur.remaining <= LEG_MAX_SCORE) {
        return adviseLeg(cur.remaining, cur.dartsLeft, { throwModel: o.throwModel, outRule: o.outRule }, cur.visitStart ?? cur.remaining).aims.map(label);
      }
      return adviseSetup(cur.remaining, cur.dartsLeft, o).aims.map(label);
    }
    return null;
  },

  explainCurrent(state) {
    const cur = state.current;
    if (!cur || !canFinish(cur.remaining, cur.dartsLeft, state.config.outRule)) return null;
    return explain(cur.remaining, cur.dartsLeft, strategyOptions(state.config));
  },
};
