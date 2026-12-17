/**
 * Scoring trainer (phase 12): visits of three darts at a treble (or the bull). You can switch the aim at any
 * dart, e.g. to T19 when the T20 bed is blocked; every dart stores its aim. Average from the darts thrown, so a
 * part visit at the end doesn't skew it.
 */
import { parseSegment, scoreOf } from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';

export const SCORING_AIMS = ['T20', 'T19', 'T18', 'Bull'] as const;

export interface ScoringConfig {
  /** Aim at the start; you can switch any time. */
  readonly aim: string;
  /** Visits to play; null = until you end it. */
  readonly rounds: number | null;
}

export type ScoringEvent =
  | { readonly type: 'dart'; readonly hit: string; readonly aim: string; readonly at?: { readonly x: number; readonly y: number } }
  | { readonly type: 'end' };

export interface ScoringDart { readonly hit: string; readonly aim: string; readonly points: number }
export interface ScoringVisit { readonly darts: readonly ScoringDart[]; readonly total: number }
export interface AimTally { readonly darts: number; readonly trebles: number; readonly number: number }

export interface ScoringState {
  readonly config: ScoringConfig;
  /** Every visit so far; the last one may have fewer than 3 darts. */
  readonly visits: readonly ScoringVisit[];
  /** Per aim: darts, darts in the treble (the bull for the bull), darts on the number (any ring; 25 or 50 for the bull). */
  readonly byAim: Readonly<Record<string, AimTally>>;
  readonly ended: boolean;
}

export interface ScoringSummary extends ModeSummary {
  readonly darts: number;
  readonly points: number;
  /** Three-dart average; null before the first dart. */
  readonly average: number | null;
  readonly highest: number | null;
  /** Visits of 100+, 140+ and 180. */
  readonly tons: number;
  readonly tonForties: number;
  readonly maxes: number;
  /** Shares of all darts: in the aimed treble / on the aimed number. */
  readonly trebleRate: number | null;
  readonly numberRate: number | null;
}

const full = (v: ScoringVisit) => v.darts.length === 3;

export const scoring: GameMode<ScoringConfig, ScoringState, ScoringEvent> & { readonly defaultConfig: ScoringConfig } = {
  id: 'scoring',
  name: 'Scoring trainer',
  defaultConfig: Object.freeze({ aim: 'T20', rounds: 10 }),

  init: (config) => ({ config, visits: [], byAim: {}, ended: false }),

  apply(s, e) {
    if (scoring.isFinished(s)) return s;
    if (e.type === 'end') return { ...s, ended: true };
    if (e.type !== 'dart') return s;
    const hit = parseSegment(e.hit);
    const aim = parseSegment(e.aim);
    if (!hit || !aim) return s;
    const points = scoreOf(hit);
    const dart: ScoringDart = { hit: e.hit, aim: e.aim, points };
    const last = s.visits.at(-1);
    const visits = !last || full(last)
      ? [...s.visits, { darts: [dart], total: points }]
      : [...s.visits.slice(0, -1), { darts: [...last.darts, dart], total: last.total + points }];
    const onNumber = aim.ring === 'DB' ? hit.ring === 'DB' || hit.ring === 'SB' : hit.number === aim.number && hit.ring !== 'MISS';
    const t = s.byAim[e.aim] ?? { darts: 0, trebles: 0, number: 0 };
    const byAim = { ...s.byAim, [e.aim]: { darts: t.darts + 1, trebles: t.trebles + (hit === aim ? 1 : 0), number: t.number + (onNumber ? 1 : 0) } };
    return { ...s, visits, byAim };
  },

  isFinished: (s) => s.ended || (s.config.rounds !== null && s.visits.length >= s.config.rounds && full(s.visits.at(-1)!)),

  summary: (s) => scoringSummary(s),
};

/** The summary with its scoring fields typed. */
export function scoringSummary(s: ScoringState): ScoringSummary {
    const darts = s.visits.reduce((n, v) => n + v.darts.length, 0);
    const points = s.visits.reduce((n, v) => n + v.total, 0);
    const done = s.visits.filter(full);
    const tally = Object.values(s.byAim);
    const trebles = tally.reduce((n, t) => n + t.trebles, 0);
    const number = tally.reduce((n, t) => n + t.number, 0);
    return {
      rounds: done.length,
      // successes: visits of 100 or more (what "rounds right" means here)
      successes: done.filter((v) => v.total >= 100).length,
      successRate: done.length ? done.filter((v) => v.total >= 100).length / done.length : null,
      darts, points,
      average: darts ? (points / darts) * 3 : null,
      highest: done.length ? Math.max(...done.map((v) => v.total)) : null,
      tons: done.filter((v) => v.total >= 100).length,
      tonForties: done.filter((v) => v.total >= 140).length,
      maxes: done.filter((v) => v.total === 180).length,
      trebleRate: darts ? trebles / darts : null,
      numberRate: darts ? number / darts : null,
    };
}
