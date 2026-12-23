/**
 * Cricket: close 15–20 and the bull (3 marks each; a double is 2, a treble 3, the bull 2).
 * Marks beyond 3 score points while an opponent still has the number open. The first player to close
 * everything with at least as many points as everyone else wins. Solo: close everything (marks per round count).
 */
import { parseSegment, type Segment, type ThrowSpec } from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';

export const CRICKET_NUMBERS = Object.freeze([20, 19, 18, 17, 16, 15, 25]);

export interface CricketConfig {
  readonly players: readonly string[];
  /** Player index who throws first (default 0). */
  readonly firstThrow?: number;
  /** Profiles playing, per player index (null = guest or computer), so the game counts for each. */
  readonly profiles?: readonly (string | null)[];
  /** Computer players: player index → scatter σ in mm. */
  readonly bots?: Readonly<Record<number, number>>;
  /** Fixes the computer's darts. */
  readonly seed?: number;
  /** Suggest an aim (phase 40). Absent, as in older games = no. */
  readonly hints?: boolean;
  /** Your scatter when the game began: the suggestion is worked out from it. */
  readonly throwSigma?: number;
  readonly throwSpec?: ThrowSpec;
}
export type CricketEvent = {
  readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number };
  /** What you aimed at: the suggestion, or the aim you named (`ownAim`). */
  readonly aim?: string; readonly ownAim?: boolean;
  /** Thrown by the computer. */
  readonly bot?: true;
};

export interface CricketPlayer {
  readonly name: string;
  readonly marks: Readonly<Record<number, number>>;
  readonly points: number;
  readonly darts: number;
  readonly totalMarks: number;
}

export interface CricketState {
  readonly config: CricketConfig;
  readonly players: readonly CricketPlayer[];
  readonly current: number;
  readonly visitDarts: readonly string[];
  /** The visit completed before this one, so you can see what the computer threw. */
  readonly lastVisit: { readonly player: number; readonly darts: readonly string[] } | null;
  readonly winner: number | null;
}

export const cricketClosedAll = (p: CricketPlayer) => CRICKET_NUMBERS.every((n) => (p.marks[n] ?? 0) >= 3);

/** Marks per round of three darts; null before the first dart. */
export const marksPerRound = (p: Pick<CricketPlayer, 'darts' | 'totalMarks'>) => (p.darts ? (3 * p.totalMarks) / p.darts : null);

/** The number a dart counts for (25 = bull, null = none) and its marks. */
export function cricketMarks(seg: Segment): { readonly number: number | null; readonly marks: number } {
  const number = seg.ring === 'SB' || seg.ring === 'DB' ? 25 : seg.number;
  if (number === null || !CRICKET_NUMBERS.includes(number)) return { number: null, marks: 0 };
  return { number, marks: seg.ring === 'T' ? 3 : seg.ring === 'D' || seg.ring === 'DB' ? 2 : seg.ring === 'MISS' ? 0 : 1 };
}

export const isCricketBotTurn = (s: CricketState) => s.winner === null && s.config.bots?.[s.current] !== undefined;

export const cricket: GameMode<CricketConfig, CricketState, CricketEvent> & { readonly defaultConfig: CricketConfig } = {
  id: 'cricket',
  name: 'Cricket',
  defaultConfig: Object.freeze({ players: Object.freeze(['You']) }),

  init: (config) => ({
    config,
    players: config.players.map((name) => ({ name, marks: {}, points: 0, darts: 0, totalMarks: 0 })),
    current: Number.isInteger(config.firstThrow) && config.firstThrow! >= 0 && config.firstThrow! < config.players.length ? config.firstThrow! : 0,
    visitDarts: [],
    lastVisit: null,
    winner: null,
  }),

  apply(s, e) {
    if (s.winner !== null || e.type !== 'dart' || !!e.bot !== isCricketBotTurn(s)) return s;
    const seg = parseSegment(e.hit);
    if (!seg) return s;
    const { number, marks: hitMarks } = cricketMarks(seg);
    const me = s.players[s.current]!;
    let marks = me.marks;
    let points = me.points;
    let added = 0;
    if (number !== null && hitMarks > 0) {
      const had = marks[number] ?? 0;
      const toClose = Math.max(0, 3 - had);
      const extra = Math.max(0, hitMarks - toClose);
      const openForOthers = s.players.some((p, i) => i !== s.current && (p.marks[number] ?? 0) < 3);
      if (extra > 0 && openForOthers) points += extra * (number === 25 ? 25 : number);
      marks = { ...marks, [number]: Math.min(3, had + hitMarks) };
      added = Math.min(hitMarks, toClose) + (openForOthers ? extra : 0);
    }
    const players = s.players.map((p, i) => (i === s.current ? { ...p, marks, points, darts: p.darts + 1, totalMarks: p.totalMarks + added } : p));
    const meNow = players[s.current]!;
    if (cricketClosedAll(meNow) && players.every((p, i) => i === s.current || meNow.points >= p.points)) {
      return { ...s, players, winner: s.current, visitDarts: [...s.visitDarts, e.hit] };
    }
    const visitDarts = [...s.visitDarts, e.hit];
    if (visitDarts.length >= 3) return { ...s, players, current: (s.current + 1) % players.length, visitDarts: [], lastVisit: { player: s.current, darts: visitDarts } };
    return { ...s, players, visitDarts };
  },

  isFinished: (s) => s.winner !== null,

  summary(s): ModeSummary {
    const me = s.players[0]!;
    const rounds = Math.ceil(me.darts / 3);
    return { rounds, successes: me.totalMarks, successRate: null, marksPerRound: marksPerRound(me), perRound: s.players.map(marksPerRound), winner: s.winner === null ? null : s.players[s.winner]!.name };
  },
};
