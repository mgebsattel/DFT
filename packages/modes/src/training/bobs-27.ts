/**
 * Bob's 27 (doubles practice): start on 27, three darts at D1, D2 … D20, then the bull.
 * Each hit adds the double's value; a round with no hits takes it away. At 0 or below the game is over.
 */
import { parseSegment } from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';

export interface Bobs27Config {
  readonly includeBull: boolean;
}

/** A whole round as a hit count, or single darts (pad or board; three make a round). */
export type Bobs27Event =
  | { readonly type: 'round'; readonly hits: 0 | 1 | 2 | 3 | number }
  | { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number }; readonly aim?: string };

export interface Bobs27State {
  readonly config: Bobs27Config;
  readonly score: number;
  /** 1–20, 25 for the bull, null when over. */
  readonly target: number | null;
  readonly rounds: readonly { readonly target: number; readonly hits: number; readonly score: number }[];
  /** True if the game ended by dropping to 0 or below. */
  readonly bust: boolean;
  /** Darts thrown so far in this round when entered one by one. */
  readonly pending: readonly string[];
}

/** The double of a round's target: D1–D20, or the bull. */
export const bobsAim = (target: number): string => (target === 25 ? 'Bull' : `D${target}`);

const value = (target: number) => (target === 25 ? 50 : target * 2);

export const bobs27: GameMode<Bobs27Config, Bobs27State, Bobs27Event> & { readonly defaultConfig: Bobs27Config } = {
  id: 'bobs-27',
  name: "Bob's 27",
  defaultConfig: Object.freeze({ includeBull: true }),

  init: (config) => ({ config, score: 27, target: 1, rounds: [], bust: false, pending: [] }),

  apply(s, e) {
    if (s.target === null) return s;
    let hits: number;
    if (e.type === 'dart') {
      const seg = parseSegment(e.hit);
      if (!seg) return s;
      const pending = [...s.pending, e.hit];
      if (pending.length < 3) return { ...s, pending };
      const aim = parseSegment(bobsAim(s.target));
      hits = pending.filter((h) => parseSegment(h) === aim).length;
    } else if (e.type === 'round') {
      if (s.pending.length) return s; // a round started dart by dart is finished dart by dart
      hits = Math.max(0, Math.min(3, Math.floor(e.hits)));
    } else return s;
    const score = s.score + (hits ? hits * value(s.target) : -value(s.target));
    const rounds = [...s.rounds, { target: s.target, hits, score }];
    if (score <= 0) return { ...s, score, rounds, target: null, bust: true, pending: [] };
    const next = s.target === 25 ? null : s.target === 20 ? (s.config.includeBull ? 25 : null) : s.target + 1;
    return { ...s, score, rounds, target: next, pending: [] };
  },

  isFinished: (s) => s.target === null,

  summary(s): ModeSummary {
    const darts = s.rounds.length * 3;
    const hits = s.rounds.reduce((n, r) => n + r.hits, 0);
    return { rounds: s.rounds.length, successes: hits, successRate: darts ? hits / darts : null, score: s.score };
  },
};
