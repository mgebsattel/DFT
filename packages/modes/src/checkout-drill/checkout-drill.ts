import { planFor, type VisitPlan } from '../visit-plan';
import {
  throwModelFor, type ThrowSpec,
  STANDARD_PROFILE, bestRoute, customProfile, explain, finishPool, judgeRoute, label, parseSegment,
  LEG_MAX_SCORE, NEXT_VISIT_WEIGHT, checkoutSolver, legSolver, MISS, applyDart, canFinish, routeCredit, type EvaluatorId, type Explanation, type OutRule, type Route, type Segment, type StrategyOptions,
} from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';
import { nextRandom } from '../rng';
import { dartRandom, sampleLabel } from '../simulate';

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
      /** Only the finishes with a weight, picked for this session (phase 37): not "weakest first". */
      readonly chosen?: boolean;
    };

export interface CheckoutDrillConfig {
  readonly source: FinishSource;
  /**
   * quiz: name the route you'd take · board: enter the darts you actually throw ·
   * sim (phase 20): choose where to aim, your scatter decides where it lands, and each aim is graded.
   */
  readonly style: 'quiz' | 'board' | 'sim';
  readonly dartsPerVisit: 1 | 2 | 3;
  /**
   * Visits allowed per finish (board and sim; default 1). 2 or 3 visits of 3 darts make a 6- or 9-dart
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
  | { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number }; /** What you aimed at when it was thrown (phase 8). */ readonly aim?: string; /** You set the aim yourself, against the plan (phase 36). */ readonly ownAim?: boolean }
  | { readonly type: 'answer'; readonly route: readonly string[] }
  | { readonly type: 'skip' }
  | { readonly type: 'undo' };

/** Sim style: one aim you chose, where it landed, and how it compares with the best aim from that spot. */
export interface AimDecision {
  readonly aim: string;
  readonly hit: string;
  /** The best aim from that spot for your scatter. */
  readonly best: string;
  /** Your aim's value ÷ the best aim's value (1 = as good as the best). */
  readonly credit: number;
  /** The previous dart of this visit missed what it was aimed at: this aim is a re-route. */
  readonly afterMiss: boolean;
  /** Finishable this visit: P(checkout this visit) for your aim and the best one. */
  readonly p?: number;
  readonly bestP?: number;
  /** Setting up a later visit: expected visits to finish for your aim and the best one. */
  readonly visits?: number;
  readonly bestVisits?: number;
  /**
   * No finish possible this visit (P ≈ 0 for every aim): P(checkout next visit) for your aim and the best one,
   * averaged over where the dart may land (busts count from the visit's start), and what each leaves on a hit.
   */
  readonly next?: number;
  readonly bestNext?: number;
  readonly leave?: number | null;
  readonly bestLeave?: number | null;
}

/** An aim at least this close to the best counts as the best (ties and rounding). */
export const BEST_AIM = 0.995;
/** Below this P(checkout this visit) for the best aim, aims are compared by the finish they leave instead. */
const NO_FINISH_NOW = 0.005;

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
  /** Sim style: every aim of the round. */
  readonly decisions?: readonly AimDecision[];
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
  /** Sim style: the aims so far this round. */
  readonly decisions?: readonly AimDecision[];
}

/** Visits per finish this config allows (quiz is always one visit). */
export const visitsPerFinish = (c: CheckoutDrillConfig): number => (c.style === 'quiz' ? 1 : c.visits ?? 1);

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
  /** Sim style: aims chosen, how many were the best, and the same for aims after a miss; credit = average credit. */
  readonly aims?: { decisions: number; best: number; afterMiss: number; afterMissBest: number; credit: number };
}

/** The throw model a sim session throws with (its stored scatter). */
function simModel(cfg: CheckoutDrillConfig) {
  const m = strategyOptions(cfg).throwModel;
  if (!m) throw new Error('A simulated session needs a scatter (throwSigma or throwSpec)');
  return m;
}

/**
 * Where a dart aimed at `aim` lands in the current round of a sim session (a label). Fixed per session seed, round
 * and dart: the UI stores the result as an ordinary dart event, so replays and undo give the same landing.
 */
export function simulatedDart(state: CheckoutDrillState, aim: string): string {
  const cur = state.current;
  if (!cur) throw new Error('No round in progress');
  return sampleLabel(simModel(state.config), aim, dartRandom(state.config.seed, state.history.length, cur.thrown.length));
}

/** Grade an aim from the current spot: against P(checkout) when this visit can finish, else expected visits. */
function gradeAim(cfg: CheckoutDrillConfig, cur: CurrentRound, aim: Segment, hit: string): AimDecision {
  const model = simModel(cfg);
  const start = cur.visitStart ?? cur.score;
  const inVisit = cfg.dartsPerVisit - cur.dartsLeft;
  const prev = inVisit > 0 ? cur.decisions?.[cur.decisions.length - 1] : undefined;
  const afterMiss = !!prev && prev.hit !== prev.aim;
  const base = { aim: label(aim), hit, afterMiss };
  const setup = (cur.visit ?? 1) < visitsPerFinish(cfg) && !canFinish(cur.remaining, cur.dartsLeft, cfg.outRule) && cur.remaining <= LEG_MAX_SCORE;
  if (setup) {
    const leg = legSolver(model, cfg.outRule);
    const best = leg.ranked(cur.remaining, cur.dartsLeft, start)[0];
    const visits = leg.followValue([aim], cur.remaining, cur.dartsLeft, start);
    if (best) return { ...base, best: label(best.aim), credit: visits > 0 ? Math.min(1, best.visits / visits) : 1, visits, bestVisits: best.visits };
  }
  const solver = checkoutSolver(model, cfg.outRule);
  const best = solver.state(cur.remaining, cur.dartsLeft, start);
  const mine = solver.aimValue(cur.remaining, cur.dartsLeft, start, aim);
  const credit = best.v > 0 ? Math.max(0, Math.min(1, mine.v / best.v)) : 1;
  const bestLabel = best.aim ? label(best.aim) : label(aim);
  if (best.p < NO_FINISH_NOW) {
    // Nothing finishes this visit: what counts is the finish the dart leaves (v is then only the next-visit term).
    const leaveOf = (s: Segment) => { const r = applyDart(cur.remaining, s, cfg.outRule); return r.kind === 'continue' ? r.remaining : null; };
    return { ...base, best: bestLabel, credit, next: mine.v / NEXT_VISIT_WEIGHT, bestNext: best.v / NEXT_VISIT_WEIGHT, leave: leaveOf(aim), bestLeave: best.aim ? leaveOf(best.aim) : null };
  }
  return { ...base, best: bestLabel, credit, p: mine.p, bestP: best.p };
}

export type CheckoutDrill = Omit<GameMode<CheckoutDrillConfig, CheckoutDrillState, DrillEvent>, 'summary'> & {
  summary(state: CheckoutDrillState): CheckoutDrillSummary;
  /** Recommended route from the current situation (re-planned after every dart), as labels. */
  plan(state: CheckoutDrillState): readonly string[] | null;
  /** Full explanation of the current situation, for the "Why?" panel. */
  explainCurrent(state: CheckoutDrillState): Explanation | null;
  /** The plan with what explains it (phase 38); with no finish left, the best leave. */
  advice(state: CheckoutDrillState): VisitPlan | null;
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
        if (cfg.style === 'quiz') return state;
        const seg = parseSegment(event.hit);
        if (!seg) return state;
        let decisions = cur.decisions;
        if (cfg.style === 'sim') {
          const aim = event.aim ? parseSegment(event.aim) : null;
          if (!aim || aim === MISS) return state;
          decisions = [...(decisions ?? []), gradeAim(cfg, cur, aim, label(seg))];
        }
        const sim = decisions ? { decisions } : {};
        const result = applyDart(cur.remaining, seg, cfg.outRule);
        const dartsLeft = cur.dartsLeft - 1;
        const thrown = [...cur.thrown, label(seg)];
        const allowed = visitsPerFinish(cfg);
        const visit = cur.visit ?? 1;
        const visitStart = cur.visitStart ?? cur.score;
        const base = {
          score: cur.score, thrown, answer: null, recommended: recommendedFor(state, cur.score), rank: null,
          ...(allowed > 1 ? { visits: visit } : {}),
          ...sim,
        };
        if (result.kind === 'finished') return finishRound(state, { ...base, outcome: 'checked-out', leave: null });
        const visitOver = result.kind === 'bust' || dartsLeft === 0;
        if (visitOver && visit < allowed) {
          // Next visit: from what is left, or from this visit's start after a bust.
          const next = result.kind === 'bust' ? visitStart : result.remaining;
          return { ...state, current: { ...cur, remaining: next, dartsLeft: cfg.dartsPerVisit, thrown, visit: visit + 1, visitStart: next, ...sim } };
        }
        if (result.kind === 'bust') return finishRound(state, { ...base, outcome: 'bust', leave: visitStart });
        if (dartsLeft === 0) return finishRound(state, { ...base, outcome: 'not-finished', leave: result.remaining });
        return { ...state, current: { ...cur, remaining: result.remaining, dartsLeft, thrown, ...sim } };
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
    const all = played.flatMap((r) => r.decisions ?? []);
    const isBest = (d: AimDecision) => d.credit >= BEST_AIM;
    const after = all.filter((d) => d.afterMiss);
    const aims = state.config.style === 'sim'
      ? { decisions: all.length, best: all.filter(isBest).length, afterMiss: after.length, afterMissBest: after.filter(isBest).length, credit: all.length ? all.reduce((s, d) => s + d.credit, 0) / all.length : 0 }
      : undefined;
    return {
      ...(aims ? { aims } : {}),
      rounds: played.length,
      successes,
      successRate: played.length ? points / played.length : null,
      points,
      averageDarts: checkouts.length ? checkouts.reduce((s, r) => s + r.thrown.length, 0) / checkouts.length : null,
      byScore,
    };
  },

  advice(state) {
    const cur = state.current;
    if (!cur) return null;
    return planFor(strategyOptions(state.config), {
      remaining: cur.remaining, dartsLeft: cur.dartsLeft, visitStart: cur.visitStart ?? cur.remaining,
      more: (cur.visit ?? 1) < visitsPerFinish(state.config),
    });
  },

  plan(state) {
    const p = checkoutDrill.advice(state);
    // No finish left and no visit to follow: the round can't be checked out any more.
    return p && (p.kind === 'checkout' || (state.current!.visit ?? 1) < visitsPerFinish(state.config)) ? p.route : null;
  },

  explainCurrent(state) {
    const cur = state.current;
    if (!cur || !canFinish(cur.remaining, cur.dartsLeft, state.config.outRule)) return null;
    return explain(cur.remaining, cur.dartsLeft, strategyOptions(state.config));
  },
};
