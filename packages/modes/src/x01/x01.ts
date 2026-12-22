/**
 * X01: 301 / 501 / any start, in and out rules, legs and sets, one or more players.
 * Darts are entered one at a time; a visit ends after 3 darts, a bust or a checkout. A visit can also be entered
 * as its total (phase 8): then the single darts are unknown, and stats that need them skip that visit.
 */
import {
  LEG_MAX_SCORE, adviseLeg, adviseSetup, applyDart, bestRoute, canFinish, customProfile, isVisitScore, throwModelFor, type ThrowSpec, isDouble, isTreble, label, parseSegment, scoreOf,
  type EvaluatorId, type InRule, type OutRule, type Segment, type StrategyOptions,
} from '@dft/core';
import { strategyFrom } from '../checkout-drill/checkout-drill';
import type { GameMode, ModeSummary } from '../game-mode';

export interface X01Config {
  readonly startScore: number;
  readonly inRule: InRule;
  readonly outRule: OutRule;
  readonly players: readonly string[];
  /** Legs needed to win a set (first to N). */
  readonly legsToWinSet: number;
  /** Sets needed to win the match (first to N). 1 = a plain legs match. */
  readonly setsToWin: number;
  /** Show the recommended route / set-up aims. */
  readonly hints: boolean;
  /** Strategy for hints, copied from the settings at start. */
  readonly favouriteDoubles?: readonly number[];
  /** Your measured doubles (phase 15), copied in at the start. */
  readonly doubleRatios?: Readonly<Record<number, number>>;
  readonly weights?: Readonly<Partial<Record<EvaluatorId, number>>>;
  readonly throwSigma?: number;
  /** Player index who throws first in the first leg (default 0); after that the start alternates per leg. */
  readonly firstThrow?: number;
  /** Profiles playing, per player index (null = guest or computer), so the game counts for each (phase 7). */
  readonly profiles?: readonly (string | null)[];
  /** Computer players: player index → scatter σ in mm (phase 6). */
  readonly bots?: Readonly<Record<number, number>>;
  /** Seed for the computer players' darts. */
  readonly seed?: number;
  /** Elliptical scatter with bias (phase 6), preferred over throwSigma when set. */
  readonly throwSpec?: ThrowSpec;
}

export const DEFAULT_X01_CONFIG: X01Config = Object.freeze({
  startScore: 501, inRule: 'straight', outRule: 'double', players: Object.freeze(['You']),
  legsToWinSet: 1, setsToWin: 1, hints: true,
}) as X01Config;

export type X01Event =
  | {
    readonly type: 'dart';
    readonly hit: string;
    readonly at?: { readonly x: number; readonly y: number };
    /** What you aimed at, stored with the dart (phase 8): the suggestion, or one you set yourself (`ownAim`). */
    readonly aim?: string;
    readonly ownAim?: boolean;
    /** Thrown by a computer player (undo takes these back together with your last dart). */
    readonly bot?: boolean;
  }
  | {
    /** A whole visit entered as its total. A checkout says how many darts it took; `bust` for a bust you can't type as a total. */
    readonly type: 'visit';
    readonly total: number;
    readonly darts?: 1 | 2 | 3;
    readonly bust?: boolean;
  };

export interface Visit {
  readonly player: number;
  readonly leg: number;
  readonly start: number;
  readonly darts: readonly string[];
  /** Points that counted (0 for a bust). */
  readonly scored: number;
  readonly result: 'open' | 'done' | 'bust' | 'checkout';
  /** Score left after each dart (before a bust reset), for darts-at-double stats. Empty for a total. */
  readonly before: readonly number[];
  /** Entered as a total: the number of darts (single darts unknown). */
  readonly totalDarts?: number;
}

/** Darts thrown in a visit, whether entered dart by dart or as a total. */
export const dartsIn = (v: Visit): number => v.totalDarts ?? v.darts.length;

/**
 * Points of darts `from`..`to` (0-based, `to` exclusive) of a visit. A bust scores nothing; a visit entered as a
 * total has no single darts, so its points are shared evenly over its darts.
 */
export function visitPoints(v: Visit, from: number, to: number): number {
  const n = dartsIn(v);
  if (to <= from) return 0;
  if (v.result === 'bust') return 0;
  if (v.totalDarts !== undefined) return (v.scored * (to - from)) / n;
  const left = (i: number) => (i < n ? v.before[i]! : v.start - v.scored);
  return left(from) - left(to);
}

/** Can this visit be entered as a total right now? (Nothing thrown yet this visit, and in the game.) */
export const canEnterTotal = (s: X01State): boolean =>
  s.winner === null && s.visit.darts.length === 0 && (s.players[s.current]!.opened || s.config.inRule === 'straight');

export interface X01Player {
  readonly name: string;
  readonly remaining: number;
  /** Has this player opened (double / master in)? Always true for straight in. */
  readonly opened: boolean;
  readonly legs: number;
  readonly sets: number;
  readonly legDarts: number;
}

export interface X01State {
  readonly config: X01Config;
  readonly players: readonly X01Player[];
  readonly current: number;
  readonly legStarter: number;
  /** Legs played so far (0-based index of the current leg). */
  readonly leg: number;
  readonly visit: Visit;
  readonly visits: readonly Visit[];
  readonly winner: number | null;
}

const opensWith = (s: Segment, rule: InRule) =>
  rule === 'straight' ? scoreOf(s) > 0 : rule === 'double' ? isDouble(s) : isDouble(s) || isTreble(s);

function newVisit(state: Pick<X01State, 'players' | 'current' | 'leg'>): Visit {
  return { player: state.current, leg: state.leg, start: state.players[state.current]!.remaining, darts: [], scored: 0, result: 'open', before: [] };
}

function freshLeg(players: readonly X01Player[], cfg: X01Config): X01Player[] {
  return players.map((p) => ({ ...p, remaining: cfg.startScore, opened: cfg.inRule === 'straight', legDarts: 0 }));
}

export function x01Strategy(c: X01Config): StrategyOptions {
  return strategyFrom(c);
}

function endVisit(s: X01State, visit: Visit): X01State {
  const next = (s.current + 1) % s.players.length;
  const base = { players: s.players, current: next, leg: s.leg };
  return { ...s, current: next, visits: [...s.visits, visit], visit: newVisit(base) };
}

/** The current player checks out with `visit`: count the leg (and set), then the next leg or the end of the match. */
function checkout(state: X01State, visit: Visit, legDarts: number): X01State {
  const cfg = state.config;
  let players = state.players.map((x, i) => (i === state.current ? { ...x, remaining: 0, legDarts, legs: x.legs + 1 } : x));
  let winner: number | null = null;
  if (players[state.current]!.legs >= cfg.legsToWinSet) {
    players = players.map((x, i) => ({ ...x, legs: 0, sets: i === state.current ? x.sets + 1 : x.sets }));
    if (players[state.current]!.sets >= cfg.setsToWin) winner = state.current;
  }
  const visits = [...state.visits, visit];
  if (winner !== null) return { ...state, players, visits, winner, visit: { ...newVisit(state), darts: [] } };
  // Next leg: the next player starts.
  const legStarter = (state.legStarter + 1) % players.length;
  const fresh = freshLeg(players, cfg);
  const base = { players: fresh, current: legStarter, leg: state.leg + 1 };
  return { ...state, ...base, legStarter, visits, visit: newVisit(base) };
}

/**
 * A visit entered as its total. Refused (state unchanged) when darts were already entered this visit, the player
 * isn't in yet under a double/master in rule, the total isn't a three-dart score, or a checkout's dart count can't
 * finish the score. Over the score or leaving 1 (double/master out) is a bust.
 */
function applyTotal(state: X01State, e: Extract<X01Event, { type: 'visit' }>): X01State {
  if (!canEnterTotal(state)) return state;
  const cfg = state.config;
  const p = state.players[state.current]!;
  const v = state.visit;
  const entered = { ...v, darts: [], before: [], totalDarts: 3 };
  const bust = (): X01State => {
    const players = state.players.map((x, i) => (i === state.current ? { ...x, opened: true, legDarts: x.legDarts + 3 } : x));
    return endVisit({ ...state, players }, { ...entered, scored: 0, result: 'bust' });
  };
  if (e.bust) return bust();
  if (!Number.isInteger(e.total) || !isVisitScore(e.total)) return state;
  const left = p.remaining - e.total;
  if (left === 0) {
    const n = e.darts ?? 3;
    if (!canFinish(p.remaining, n, cfg.outRule)) return state;
    return checkout(state, { ...entered, totalDarts: n, scored: v.start, result: 'checkout' }, p.legDarts + n);
  }
  if (left < 0 || (left === 1 && cfg.outRule !== 'straight')) return bust();
  const players = state.players.map((x, i) => (i === state.current ? { ...x, remaining: left, opened: true, legDarts: x.legDarts + 3 } : x));
  return endVisit({ ...state, players }, { ...entered, scored: e.total, result: 'done' });
}

export type X01Hint =
  | { readonly kind: 'checkout'; readonly route: readonly string[] }
  | { readonly kind: 'setup'; readonly route: readonly string[]; readonly leave: number; readonly visits?: number }
  | { readonly kind: 'score' };

export type X01 = GameMode<X01Config, X01State, X01Event> & {
  /** What to aim for now: the checkout route, set-up aims, or just score. */
  hint(state: X01State): X01Hint | null;
};

export const x01: X01 = {
  id: 'x01',
  name: 'X01',

  init(config) {
    const players = freshLeg(config.players.map((name) => ({ name, remaining: 0, opened: false, legs: 0, sets: 0, legDarts: 0 })), config);
    const first = Number.isInteger(config.firstThrow) && config.firstThrow! >= 0 && config.firstThrow! < players.length ? config.firstThrow! : 0;
    const base = { players, current: first, leg: 0 };
    return { config, ...base, legStarter: first, visit: newVisit(base), visits: [], winner: null };
  },

  apply(state, event) {
    if (state.winner !== null) return state;
    if (event.type === 'visit') return applyTotal(state, event);
    if (event.type !== 'dart') return state;
    const seg = parseSegment(event.hit);
    if (!seg) return state;
    const cfg = state.config;
    const p = state.players[state.current]!;
    const v = state.visit;
    let opened = p.opened;
    let counts = true;
    if (!opened) {
      if (opensWith(seg, cfg.inRule)) opened = true;
      else counts = false;
    }
    const before = [...v.before, p.remaining];
    const darts = [...v.darts, label(seg)];
    const res = counts ? applyDart(p.remaining, seg, cfg.outRule) : { kind: 'continue' as const, remaining: p.remaining };
    const legDarts = p.legDarts + 1;

    if (res.kind === 'bust') {
      const players = state.players.map((x, i) => (i === state.current ? { ...x, remaining: v.start, opened: p.opened || opened, legDarts } : x));
      return endVisit({ ...state, players }, { ...v, darts, before, scored: 0, result: 'bust' });
    }

    if (res.kind === 'finished') return checkout(state, { ...v, darts, before, scored: v.start, result: 'checkout' }, legDarts);

    const remaining = res.remaining;
    const players = state.players.map((x, i) => (i === state.current ? { ...x, remaining, opened, legDarts } : x));
    const visit: Visit = { ...v, darts, before, scored: v.start - remaining };
    if (darts.length >= 3) return endVisit({ ...state, players }, { ...visit, result: 'done' });
    return { ...state, players, visit };
  },

  isFinished: (s) => s.winner !== null,

  summary(s): ModeSummary {
    const legs = new Set(s.visits.filter((v) => v.result === 'checkout').map((v) => v.leg)).size;
    const mine = s.visits.filter((v) => v.player === 0);
    const darts = mine.reduce((n, v) => n + dartsIn(v), 0);
    const points = mine.reduce((n, v) => n + v.scored, 0);
    return {
      rounds: legs,
      successes: s.visits.filter((v) => v.result === 'checkout' && v.player === 0).length,
      successRate: legs ? s.visits.filter((v) => v.result === 'checkout' && v.player === 0).length / legs : null,
      average: darts ? (points / darts) * 3 : null,
      // Every player's average, so each profile in a game between profiles sees their own (phase 7).
      averages: s.players.map((_, i) => {
        const vs = s.visits.filter((v) => v.player === i);
        const d = vs.reduce((n, v) => n + dartsIn(v), 0);
        return d ? (vs.reduce((n, v) => n + v.scored, 0) / d) * 3 : null;
      }),
      winner: s.winner === null ? null : s.config.players[s.winner],
    };
  },

  hint(s) {
    if (s.winner !== null) return null;
    const p = s.players[s.current]!;
    if (!p.opened) return { kind: 'score' };
    const dartsLeft = 3 - s.visit.darts.length;
    const o = x01Strategy(s.config);
    if (canFinish(p.remaining, dartsLeft, s.config.outRule)) {
      const r = bestRoute(p.remaining, dartsLeft, o);
      if (r) return { kind: 'checkout', route: r.map(label) };
    }
    if (o.throwModel && s.visit.start <= LEG_MAX_SCORE) {
      // With a skill model, plan the whole leg: fewest expected visits.
      const a = adviseLeg(p.remaining, dartsLeft, o, s.visit.start);
      return { kind: 'setup', route: a.aims.map(label), leave: a.leave, visits: a.expectedVisits };
    }
    const a = adviseSetup(p.remaining, dartsLeft, o);
    return { kind: 'setup', route: a.aims.map(label), leave: a.leave };
  },
};
