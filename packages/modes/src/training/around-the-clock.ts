/** Around the Clock: hit 1 to 20 in order (optionally then the bull). */
import { parseSegment, type Segment } from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';

export interface AroundTheClockConfig {
  /** Which ring counts: any segment of the number, or only its double / treble. */
  readonly ring: 'any' | 'double' | 'treble';
  readonly includeBull: boolean;
  /** Play these targets in this order instead of 1–20 (25 = bull), e.g. your weak doubles from the training plan. */
  readonly targets?: readonly number[];
}

export type AroundTheClockEvent = { readonly type: 'dart'; readonly hit: string; readonly at?: { readonly x: number; readonly y: number }; /** What you aimed at when it was thrown (phase 8). */ readonly aim?: string };

export interface AroundTheClockState {
  readonly config: AroundTheClockConfig;
  /** 1–20, 25 for the bull, null when done. */
  readonly target: number | null;
  readonly darts: number;
  readonly hits: number;
  /** Darts needed per target, in order. */
  readonly perTarget: readonly { readonly target: number; readonly darts: number }[];
  readonly dartsOnTarget: number;
}

const BULL_TARGET = 25;

function counts(seg: Segment, target: number, ring: AroundTheClockConfig['ring']): boolean {
  if (target === BULL_TARGET) return ring === 'double' ? seg.ring === 'DB' : seg.ring === 'SB' || seg.ring === 'DB';
  if (seg.number !== target) return false;
  return ring === 'any' ? seg.ring === 'S' || seg.ring === 'D' || seg.ring === 'T' : ring === 'double' ? seg.ring === 'D' : seg.ring === 'T';
}

export function targetLabel(target: number, ring: AroundTheClockConfig['ring']): string {
  if (target === BULL_TARGET) return ring === 'double' ? 'Bull' : '25 / Bull';
  return ring === 'any' ? String(target) : `${ring === 'double' ? 'D' : 'T'}${target}`;
}

/** The segment to aim at for a target: the big single (ring 'any'), double or treble, or the bull. */
export function atcAim(target: number, ring: AroundTheClockConfig['ring']): string {
  if (target === BULL_TARGET) return 'Bull';
  return ring === 'any' ? `S${target}` : `${ring === 'double' ? 'D' : 'T'}${target}`;
}

export const aroundTheClock: GameMode<AroundTheClockConfig, AroundTheClockState, AroundTheClockEvent> & {
  readonly defaultConfig: AroundTheClockConfig;
} = {
  id: 'around-the-clock',
  name: 'Around the Clock',
  defaultConfig: Object.freeze({ ring: 'any', includeBull: true }),

  init: (config) => ({ config, target: config.targets ? config.targets[0] ?? null : 1, darts: 0, hits: 0, perTarget: [], dartsOnTarget: 0 }),

  apply(s, e) {
    if (s.target === null || e.type !== 'dart') return s;
    const seg = parseSegment(e.hit);
    if (!seg) return s;
    const darts = s.darts + 1;
    const onTarget = s.dartsOnTarget + 1;
    if (!counts(seg, s.target, s.config.ring)) return { ...s, darts, dartsOnTarget: onTarget };
    const perTarget = [...s.perTarget, { target: s.target, darts: onTarget }];
    const next = s.config.targets
      ? s.config.targets[perTarget.length] ?? null
      : s.target === BULL_TARGET ? null : s.target === 20 ? (s.config.includeBull ? BULL_TARGET : null) : s.target + 1;
    return { ...s, target: next, darts, hits: s.hits + 1, perTarget, dartsOnTarget: 0 };
  },

  isFinished: (s) => s.target === null,

  summary(s): ModeSummary {
    return { rounds: s.perTarget.length, successes: s.hits, successRate: s.darts ? s.hits / s.darts : null, darts: s.darts };
  },
};
