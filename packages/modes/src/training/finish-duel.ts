/**
 * Finish duel (phase 35): you and the computer start on the same finish and take turns of three darts. The first to
 * check out wins the round, the other one throws first in the next, and the first to `target` rounds wins the duel.
 * The computer's darts are ordinary events marked `bot`; analyses must leave them out.
 */
import { applyDart, canFinish, explain, finishPool, gaussianModel, label, parseSegment, type Explanation, type OutRule } from '@dft/core';
import { strategyOptions, type CheckoutDrillConfig } from '../checkout-drill/checkout-drill';
import type { GameMode, ModeSummary } from '../game-mode';
import { dartRandom, sampleSegment } from '../simulate';
import { engineAim } from '../x01/bot';
import { planFor, type VisitPlan } from '../visit-plan';

/** You are player 0, the computer player 1. */
export type DuelPlayer = 0 | 1;
type Pair<T> = readonly [T, T];

export interface FinishDuelConfig extends Pick<CheckoutDrillConfig, 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec' | 'doubleRatios'> {
  /** Finishes are drawn from this range (scores without a 3-dart checkout never come up). */
  readonly min: number;
  readonly max: number;
  /** Rounds needed to win. */
  readonly target: number;
  readonly opponent: { readonly name: string; /** Scatter in mm. */ readonly sigma: number };
  /** Who starts the first round; after that it alternates. */
  readonly firstThrow: DuelPlayer;
  /** Fixes the finishes and the computer's darts, so a replay or an undo can't change them. */
  readonly seed: number;
  readonly outRule: OutRule;
}

export type FinishDuelEvent =
  | { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number }; /** What you aimed at. */ readonly aim?: string; /** You set the aim yourself, against the plan (phase 36). */ readonly ownAim?: boolean; /** Thrown by the computer. */ readonly bot?: true }
  | { readonly type: 'end' };

export interface DuelVisit {
  readonly round: number;
  readonly player: DuelPlayer;
  readonly start: number;
  readonly darts: readonly string[];
  readonly result: 'scored' | 'bust' | 'checkout';
}

export interface DuelRound {
  readonly finish: number;
  readonly first: DuelPlayer;
  readonly winner: DuelPlayer;
  /** Darts each side threw in the round. */
  readonly darts: Pair<number>;
  /** What the winner had left at the start of the visit that checked out. */
  readonly out: number;
}

export interface DuelTurn {
  readonly finish: number;
  readonly first: DuelPlayer;
  readonly player: DuelPlayer;
  readonly remaining: Pair<number>;
  /** Darts thrown in this round. */
  readonly darts: Pair<number>;
  readonly visitStart: number;
  readonly dartsLeft: number;
  /** The darts of the visit being thrown. */
  readonly thrown: readonly string[];
}

export interface FinishDuelState {
  readonly config: FinishDuelConfig;
  /** null once the duel is over. */
  readonly current: DuelTurn | null;
  readonly score: Pair<number>;
  /** null while playing, and after a duel that was stopped. */
  readonly winner: DuelPlayer | null;
  readonly history: readonly DuelRound[];
  /** Completed visits of both sides. */
  readonly visits: readonly DuelVisit[];
}

const other = (p: DuelPlayer): DuelPlayer => (p === 0 ? 1 : 0);
const put = <T>(pair: Pair<T>, p: DuelPlayer, v: T): Pair<T> => (p === 0 ? [v, pair[1]] : [pair[0], v]);

/** Every finish a range can give. */
export function duelFinishes(c: Pick<FinishDuelConfig, 'min' | 'max' | 'outRule'>): number[] {
  return finishPool({ min: c.min, max: c.max, excludeBogeys: true, dartsLeft: 3, outRule: c.outRule });
}

function startRound(c: FinishDuelConfig, round: number, first: DuelPlayer, previous: number | null): DuelTurn {
  const all = duelFinishes(c);
  const pool = all.length > 1 ? all.filter((n) => n !== previous) : all;
  if (!pool.length) throw new RangeError(`No finishes between ${c.min} and ${c.max}`);
  // Its own random stream, apart from the computer's darts.
  const finish = pool[Math.floor(dartRandom(c.seed ^ 0x2f6e2b1, round, 0) * pool.length)]!;
  return { finish, first, player: first, remaining: [finish, finish], darts: [0, 0], visitStart: finish, dartsLeft: 3, thrown: [] };
}

/** The computer's next dart, or null when it isn't its turn. Fixed by the seed, the round and how many darts it has thrown. */
export function duelBotDart(s: FinishDuelState): string | null {
  const t = s.current;
  if (!t || t.player !== 1) return null;
  const model = gaussianModel(s.config.opponent.sigma);
  const aim = engineAim(model, s.config.outRule, t.remaining[1], t.dartsLeft, t.visitStart);
  return label(sampleSegment(model, aim, dartRandom(s.config.seed, s.history.length, t.darts[1])));
}

export const finishDuel: GameMode<FinishDuelConfig, FinishDuelState, FinishDuelEvent> & {
  readonly defaultConfig: FinishDuelConfig;
  /** What to aim at with your next darts; null on the computer's turn. */
  plan(state: FinishDuelState): readonly string[] | null;
  /** The same plan with what explains it (phase 38). */
  advice(state: FinishDuelState): VisitPlan | null;
  explainCurrent(state: FinishDuelState): Explanation | null;
} = {
  id: 'finish-duel',
  name: 'Finish duel',
  defaultConfig: Object.freeze({
    min: 61, max: 100, target: 3, opponent: Object.freeze({ name: 'Club', sigma: 17 }), firstThrow: 0, seed: 1, outRule: 'double', favouriteDoubles: Object.freeze([]),
  }) as FinishDuelConfig,

  init: (config) => ({ config, current: startRound(config, 0, config.firstThrow, null), score: [0, 0], winner: null, history: [], visits: [] }),

  apply(s, e) {
    const t = s.current;
    if (!t) return s;
    if (e.type === 'end') return { ...s, current: null };
    if (e.type !== 'dart' || !!e.bot !== (t.player === 1)) return s;
    const seg = parseSegment(e.hit);
    if (!seg) return s;
    const p = t.player;
    const thrown = [...t.thrown, label(seg)];
    const darts = put(t.darts, p, t.darts[p] + 1);
    const r = applyDart(t.remaining[p], seg, s.config.outRule);
    const visit = (result: DuelVisit['result']): DuelVisit[] => [...s.visits, { round: s.history.length, player: p, start: t.visitStart, darts: thrown, result }];
    if (r.kind === 'finished') {
      const score = put(s.score, p, s.score[p] + 1);
      const history = [...s.history, { finish: t.finish, first: t.first, winner: p, darts, out: t.visitStart }];
      const won = score[p] >= s.config.target;
      return {
        ...s, score, history, visits: visit('checkout'), winner: won ? p : null,
        current: won ? null : startRound(s.config, history.length, other(t.first), t.finish),
      };
    }
    const left = r.kind === 'bust' ? t.visitStart : r.remaining;
    const remaining = put(t.remaining, p, left);
    if (r.kind === 'bust' || t.dartsLeft === 1) {
      const next = other(p);
      return {
        ...s, visits: visit(r.kind === 'bust' ? 'bust' : 'scored'),
        current: { ...t, player: next, remaining, darts, visitStart: remaining[next], dartsLeft: 3, thrown: [] },
      };
    }
    return { ...s, current: { ...t, remaining, darts, dartsLeft: t.dartsLeft - 1, thrown } };
  },

  isFinished: (s) => s.current === null,

  summary(s): ModeSummary {
    const won = s.history.filter((r) => r.winner === 0);
    return {
      rounds: s.history.length,
      successes: won.length,
      successRate: s.history.length ? won.length / s.history.length : null,
      score: s.score,
      winner: s.winner,
      highest: won.length ? Math.max(...won.map((r) => r.out)) : null,
      dartsPerCheckout: won.length ? won.reduce((n, r) => n + r.darts[0], 0) / won.length : null,
    };
  },

  advice(s) {
    const t = s.current;
    if (!t || t.player !== 0) return null;
    return planFor(strategyOptions(s.config), { remaining: t.remaining[0], dartsLeft: t.dartsLeft, visitStart: t.visitStart, more: true });
  },

  plan: (s) => finishDuel.advice(s)?.route ?? null,

  explainCurrent(s) {
    const t = s.current;
    if (!t || t.player !== 0 || !canFinish(t.remaining[0], t.dartsLeft, s.config.outRule)) return null;
    return explain(t.remaining[0], t.dartsLeft, strategyOptions(s.config));
  },
};
