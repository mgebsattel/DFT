/**
 * Setup trainer: start on a score you can't finish (above 170, or a bogey number) and use one
 * visit to leave yourself a good finish.
 */
import { setupPlan, type VisitPlan } from '../visit-plan';
import {
  adviseSetup, type ThrowSpec, canFinish, judgeSetup, label, leaveValue, parseSegment, throwDart,
  type EvaluatorId, type OutRule, type Segment, type SetupAdvice, type StrategyOptions,
} from '@dft/core';
import { strategyFrom } from '../checkout-drill/checkout-drill';
import type { GameMode, ModeSummary } from '../game-mode';
import { nextRandom } from '../rng';

export interface SetupDrillConfig {
  /** Start scores are drawn from [min, max], keeping only scores with no finish in one visit. */
  readonly min: number;
  readonly max: number;
  /** Also draw bogey numbers (159, 162, …) even when outside [min, max]. */
  readonly includeBogeys: boolean;
  /** Draw only from these scores (phase 37). */
  readonly scores?: readonly number[];
  readonly style: 'quiz' | 'board';
  readonly outRule: OutRule;
  readonly rounds: number | null;
  readonly seed: number;
  readonly favouriteDoubles: readonly number[];
  /** Your measured doubles (phase 15), copied in at the start. */
  readonly doubleRatios?: Readonly<Record<number, number>>;
  readonly weights?: Readonly<Partial<Record<EvaluatorId, number>>>;
  /** Scatter in mm: plan with P(checkout) for this player (phase 4). */
  readonly throwSigma?: number;
  /** Elliptical scatter with bias (phase 6), preferred over throwSigma when set. */
  readonly throwSpec?: ThrowSpec;
}

export type SetupEvent =
  | { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number }; /** What you aimed at when it was thrown (phase 8). */ readonly aim?: string; /** You set the aim yourself, against the plan (phase 36). */ readonly ownAim?: boolean }
  | { readonly type: 'answer'; readonly aims: readonly string[] }
  | { readonly type: 'skip' }
  | { readonly type: 'undo' };

export type SetupOutcome =
  | 'set-up' // board: the visit left a finish
  | 'checked-out' // board: finished within the visit (possible from bogeys)
  | 'no-setup' // board: no finish left
  | 'bust'
  | 'correct' // quiz: the advised plan (or one just as good)
  | 'ok' // quiz: leaves a finish, but a worse one
  | 'poor' // quiz: leaves no finish, or busts
  | 'skipped';

export interface SetupRound {
  readonly start: number;
  readonly outcome: SetupOutcome;
  readonly thrown: readonly string[];
  readonly answer: readonly string[] | null;
  /** What was left after the visit (board) or after the plan if all hit (quiz). */
  readonly leave: number | null;
  readonly leaveValue: number | null;
  readonly recommended: readonly string[];
  readonly recommendedLeave: number;
}

export interface CurrentSetup {
  readonly start: number;
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly thrown: readonly string[];
}

export interface SetupDrillState {
  readonly config: SetupDrillConfig;
  readonly rng: number;
  readonly history: readonly SetupRound[];
  readonly current: CurrentSetup | null;
}

export const DEFAULT_SETUP_CONFIG: SetupDrillConfig = Object.freeze({
  min: 171, max: 300, includeBogeys: true, style: 'quiz', outRule: 'double', rounds: 10, seed: 1,
  favouriteDoubles: Object.freeze([]),
}) as SetupDrillConfig;

export function setupStrategy(c: SetupDrillConfig): StrategyOptions {
  return strategyFrom(c);
}

/** Start scores this config can draw. */
export function setupPool(c: Pick<SetupDrillConfig, 'min' | 'max' | 'includeBogeys' | 'outRule' | 'scores'>): number[] {
  if (c.scores) return [...new Set(c.scores)].filter((n) => n >= 2 && n <= 501 && !canFinish(n, 3, c.outRule)).sort((a, b) => a - b);
  const out = new Set<number>();
  for (let n = Math.max(c.min, 2); n <= Math.min(c.max, 501); n++) if (!canFinish(n, 3, c.outRule)) out.add(n);
  if (c.includeBogeys) for (let n = 2; n <= 180; n++) if (!canFinish(n, 3, c.outRule) && n > 100) out.add(n);
  return [...out].sort((a, b) => a - b);
}

const labels = (s: readonly Segment[]) => s.map(label);

function startRound(state: SetupDrillState): SetupDrillState {
  const { config } = state;
  if (config.rounds !== null && state.history.length >= config.rounds) return { ...state, current: null };
  const pool = setupPool(config);
  if (pool.length === 0) throw new RangeError('No set-up scores in this range');
  const r = nextRandom(state.rng);
  const start = pool[Math.floor(r.value * pool.length)]!;
  return { ...state, rng: r.state, current: { start, remaining: start, dartsLeft: 3, thrown: [] } };
}

function finishRound(state: SetupDrillState, round: SetupRound): SetupDrillState {
  return startRound({ ...state, history: [...state.history, round], current: null });
}

export type SetupDrill = Omit<GameMode<SetupDrillConfig, SetupDrillState, SetupEvent>, 'summary'> & {
  summary(state: SetupDrillState): ModeSummary;
  /** Advised aims from the current situation (re-planned after every dart). */
  plan(state: SetupDrillState): readonly string[] | null;
  adviceNow(state: SetupDrillState): SetupAdvice | null;
  /** The same advice as a plan (phase 38). It stays the set-up advice, also with a throw model: rounds are graded by the leave. */
  advice(state: SetupDrillState): VisitPlan | null;
};

export const setupDrill: SetupDrill = {
  id: 'setup-drill',
  name: 'Setup trainer',

  init(config) {
    return startRound({ config, rng: config.seed >>> 0, history: [], current: null });
  },

  apply(state, event) {
    const cur = state.current;
    if (!cur) return state;
    const o = setupStrategy(state.config);
    const advice = () => adviseSetup(cur.start, 3, o);

    switch (event.type) {
      case 'skip': {
        const a = advice();
        return finishRound(state, {
          start: cur.start, outcome: 'skipped', thrown: cur.thrown, answer: null, leave: null, leaveValue: null,
          recommended: labels(a.aims), recommendedLeave: a.leave,
        });
      }
      case 'answer': {
        if (state.config.style !== 'quiz') return state;
        const aims = event.aims.map(parseSegment);
        const a = advice();
        const base = { start: cur.start, thrown: [], answer: [...event.aims], recommended: labels(a.aims), recommendedLeave: a.leave };
        if (aims.some((x) => x === null)) return finishRound(state, { ...base, outcome: 'poor', leave: null, leaveValue: null });
        const v = judgeSetup(aims as Segment[], cur.start, 3, o);
        const leaveOk = v.legal && (v.leave === 0 || canFinish(v.leave, 3, state.config.outRule));
        const outcome: SetupOutcome = v.isRecommended ? 'correct' : leaveOk ? 'ok' : 'poor';
        return finishRound(state, { ...base, outcome, leave: v.legal ? v.leave : null, leaveValue: v.legal ? leaveValue(v.leave, o) : null });
      }
      case 'dart': {
        if (state.config.style !== 'board') return state;
        const seg = parseSegment(event.hit);
        if (!seg) return state;
        const step = throwDart(cur.remaining, cur.dartsLeft, seg, o);
        const thrown = [...cur.thrown, label(seg)];
        const done = (outcome: SetupOutcome, leave: number) => {
          const a = advice();
          return finishRound(state, {
            start: cur.start, outcome, thrown, answer: null, leave, leaveValue: leave > 0 ? leaveValue(leave, o) : null,
            recommended: labels(a.aims), recommendedLeave: a.leave,
          });
        };
        if (step.result.kind === 'finished') return done('checked-out', 0);
        if (step.result.kind === 'bust') return done('bust', cur.start);
        const remaining = step.result.remaining;
        if (step.dartsLeft === 0) return done(canFinish(remaining, 3, state.config.outRule) ? 'set-up' : 'no-setup', remaining);
        return { ...state, current: { ...cur, remaining, dartsLeft: step.dartsLeft, thrown } };
      }
      default:
        return state;
    }
  },

  isFinished: (state) => state.current === null,

  summary(state) {
    const played = state.history.filter((r) => r.outcome !== 'skipped');
    const successes = played.filter((r) => r.outcome === 'set-up' || r.outcome === 'checked-out' || r.outcome === 'correct').length;
    return { rounds: played.length, successes, successRate: played.length ? successes / played.length : null };
  },

  plan(state) {
    const cur = state.current;
    return cur ? labels(adviseSetup(cur.remaining, cur.dartsLeft, setupStrategy(state.config)).aims) : null;
  },

  advice(state) {
    const a = setupDrill.adviceNow(state);
    return a && setupPlan(a);
  },

  adviceNow(state) {
    const cur = state.current;
    return cur ? adviseSetup(cur.remaining, cur.dartsLeft, setupStrategy(state.config)) : null;
  },
};
