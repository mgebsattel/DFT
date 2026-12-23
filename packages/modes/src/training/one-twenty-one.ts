/**
 * 121: a checkout ladder (phase 9). Check out the target within a few visits (default 3 = 9 darts) and the
 * target goes up by one; miss and it drops back (to your last checkout, the start, or stays). Every dart is
 * planned like in the checkout trainer: the best route, or a set-up when there is no finish this visit.
 */
import {
  LEG_MAX_SCORE, adviseLeg, adviseSetup, applyDart, bestRoute, canFinish, explain, finishableWithin, label, parseSegment,
  type Explanation, type OutRule,
} from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';
import { strategyOptions, type CheckoutDrillConfig, type StrategyFields } from '../checkout-drill/checkout-drill';

export interface OneTwentyOneConfig extends Pick<CheckoutDrillConfig, 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec' | 'doubleRatios'> {
  readonly start: number;
  /** Visits (of 3 darts) per target: 3 = the classic 9 darts. */
  readonly visits: 1 | 2 | 3;
  /** After a miss: back to the last target you checked out (the start before any), try the same again, or back to the start. */
  readonly onMiss: 'safe' | 'stay' | 'start';
  /** Targets to play; null = until you stop. */
  readonly rounds: number | null;
  readonly outRule: OutRule;
}

export type OneTwentyOneEvent =
  | { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number }; /** What you aimed at (stored by the app). */ readonly aim?: string; /** You set the aim yourself, against the plan (phase 36). */ readonly ownAim?: boolean }
  /** Stop an open-ended game (or early). */
  | { readonly type: 'end' };

export interface LadderAttempt {
  readonly target: number;
  readonly checkedOut: boolean;
  readonly darts: number;
  readonly thrown: readonly string[];
}

export interface LadderTurn {
  readonly remaining: number;
  readonly dartsLeft: number;
  /** 1-based visit at this target, and the score it started on (a bust goes back to it). */
  readonly visit: number;
  readonly visitStart: number;
  readonly thrown: readonly string[];
}

export interface OneTwentyOneState {
  readonly config: OneTwentyOneConfig;
  /** The target being played (or next, once the game is over). */
  readonly target: number;
  /** The last target checked out (the start before any): where "back to your last checkout" goes. */
  readonly safe: number;
  readonly current: LadderTurn | null;
  readonly history: readonly LadderAttempt[];
}

const DARTS_PER_VISIT = 3;
/** Highest target the visits allow (3 visits: 9-dart finishes up to 501+). */
const MAX_FOR = { 1: 170, 2: 340, 3: 501 } as const;

/** The next target from `n` up that can be checked out in the allowed visits (bogey numbers are skipped). */
function finishableFrom(n: number, c: OneTwentyOneConfig): number {
  let t = Math.max(2, Math.min(n, MAX_FOR[c.visits]));
  while (t < MAX_FOR[c.visits] && !finishableWithin(t, c.visits, c.outRule)) t++;
  return t;
}

const turn = (target: number): LadderTurn => ({ remaining: target, dartsLeft: DARTS_PER_VISIT, visit: 1, visitStart: target, thrown: [] });

function nextTarget(s: OneTwentyOneState, attempt: LadderAttempt): OneTwentyOneState {
  const c = s.config;
  const history = [...s.history, attempt];
  const safe = attempt.checkedOut ? attempt.target : s.safe;
  const raw = attempt.checkedOut ? attempt.target + 1 : c.onMiss === 'stay' ? attempt.target : c.onMiss === 'start' ? c.start : s.safe;
  const target = finishableFrom(raw, c);
  const over = c.rounds !== null && history.length >= c.rounds;
  return { ...s, history, safe, target, current: over ? null : turn(target) };
}

/** What to aim at for the rest of a visit: the best route, or a set-up when there is no finish (`more`: another visit follows). */
export function planVisit(c: StrategyFields, remaining: number, dartsLeft: number, visitStart: number, more: boolean): readonly string[] {
  const o = strategyOptions(c);
  const route = bestRoute(remaining, dartsLeft, o);
  if (route) return route.map(label);
  if (more && o.throwModel && remaining <= LEG_MAX_SCORE) {
    return adviseLeg(remaining, dartsLeft, { throwModel: o.throwModel, outRule: o.outRule }, visitStart).aims.map(label);
  }
  return adviseSetup(remaining, dartsLeft, o).aims.map(label);
}

export const oneTwentyOne: GameMode<OneTwentyOneConfig, OneTwentyOneState, OneTwentyOneEvent> & {
  readonly defaultConfig: OneTwentyOneConfig;
  /** What to aim at now: the rest of the best route, or set-up aims when there's no finish this visit. */
  plan(state: OneTwentyOneState): readonly string[] | null;
  explainCurrent(state: OneTwentyOneState): Explanation | null;
} = {
  id: '121',
  name: '121',
  defaultConfig: Object.freeze({ start: 121, visits: 3, onMiss: 'safe', rounds: 10, outRule: 'double', favouriteDoubles: Object.freeze([]) }) as OneTwentyOneConfig,

  init(config) {
    const target = finishableFrom(config.start, config);
    return { config, target, safe: target, current: config.rounds === 0 ? null : turn(target), history: [] };
  },

  apply(s, e) {
    const cur = s.current;
    if (!cur) return s;
    if (e.type === 'end') return { ...s, current: null };
    if (e.type !== 'dart') return s;
    const seg = parseSegment(e.hit);
    if (!seg) return s;
    const thrown = [...cur.thrown, label(seg)];
    const result = applyDart(cur.remaining, seg, s.config.outRule);
    if (result.kind === 'finished') return nextTarget(s, { target: s.target, checkedOut: true, darts: thrown.length, thrown });
    const dartsLeft = cur.dartsLeft - 1;
    if (result.kind === 'bust' || dartsLeft === 0) {
      if (cur.visit >= s.config.visits) return nextTarget(s, { target: s.target, checkedOut: false, darts: thrown.length, thrown });
      const from = result.kind === 'bust' ? cur.visitStart : result.remaining;
      return { ...s, current: { remaining: from, dartsLeft: DARTS_PER_VISIT, visit: cur.visit + 1, visitStart: from, thrown } };
    }
    return { ...s, current: { ...cur, remaining: result.remaining, dartsLeft, thrown } };
  },

  isFinished: (s) => s.current === null,

  summary(s): ModeSummary {
    const checkouts = s.history.filter((a) => a.checkedOut);
    return {
      rounds: s.history.length,
      successes: checkouts.length,
      successRate: s.history.length ? checkouts.length / s.history.length : null,
      highest: checkouts.length ? Math.max(...checkouts.map((a) => a.target)) : null,
      dartsPerCheckout: checkouts.length ? checkouts.reduce((n, a) => n + a.darts, 0) / checkouts.length : null,
      target: s.target,
    };
  },

  plan(s) {
    const cur = s.current;
    if (!cur) return null;
    return planVisit(s.config, cur.remaining, cur.dartsLeft, cur.visitStart, cur.visit < s.config.visits);
  },

  explainCurrent(s) {
    const cur = s.current;
    if (!cur || !canFinish(cur.remaining, cur.dartsLeft, s.config.outRule)) return null;
    return explain(cur.remaining, cur.dartsLeft, strategyOptions(s.config));
  },
};
