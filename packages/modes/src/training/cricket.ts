/**
 * Cricket: close 15–20 and the bull (3 marks each; a double is 2, a treble 3, the bull 2).
 * Marks beyond 3 score points while an opponent still has the number open. The first player to close
 * everything with at least as many points as everyone else wins. Solo: close everything (marks per round count).
 */
import { parseSegment } from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';

export const CRICKET_NUMBERS = Object.freeze([20, 19, 18, 17, 16, 15, 25]);

export interface CricketConfig { readonly players: readonly string[] }
export type CricketEvent = { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number } };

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
  readonly winner: number | null;
}

const closedAll = (p: CricketPlayer) => CRICKET_NUMBERS.every((n) => (p.marks[n] ?? 0) >= 3);

export const cricket: GameMode<CricketConfig, CricketState, CricketEvent> & { readonly defaultConfig: CricketConfig } = {
  id: 'cricket',
  name: 'Cricket',
  defaultConfig: Object.freeze({ players: Object.freeze(['You']) }),

  init: (config) => ({
    config,
    players: config.players.map((name) => ({ name, marks: {}, points: 0, darts: 0, totalMarks: 0 })),
    current: 0,
    visitDarts: [],
    winner: null,
  }),

  apply(s, e) {
    if (s.winner !== null || e.type !== 'dart') return s;
    const seg = parseSegment(e.hit);
    if (!seg) return s;
    const number = seg.ring === 'SB' || seg.ring === 'DB' ? 25 : seg.number;
    const hitMarks = seg.ring === 'T' ? 3 : seg.ring === 'D' || seg.ring === 'DB' ? 2 : seg.ring === 'MISS' ? 0 : 1;
    const me = s.players[s.current]!;
    let marks = me.marks;
    let points = me.points;
    let added = 0;
    if (number !== null && CRICKET_NUMBERS.includes(number) && hitMarks > 0) {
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
    if (closedAll(meNow) && players.every((p, i) => i === s.current || meNow.points >= p.points)) {
      return { ...s, players, winner: s.current, visitDarts: [...s.visitDarts, e.hit] };
    }
    const visitDarts = [...s.visitDarts, e.hit];
    if (visitDarts.length >= 3) return { ...s, players, current: (s.current + 1) % players.length, visitDarts: [] };
    return { ...s, players, visitDarts };
  },

  isFinished: (s) => s.winner !== null,

  summary(s): ModeSummary {
    const me = s.players[0]!;
    const rounds = Math.ceil(me.darts / 3);
    return { rounds, successes: me.totalMarks, successRate: null, marksPerRound: rounds ? me.totalMarks / rounds : null, winner: s.winner === null ? null : s.players[s.winner]!.name };
  },
};
