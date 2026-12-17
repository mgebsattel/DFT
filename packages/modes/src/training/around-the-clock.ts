/**
 * Around the Clock: hit 1 to 20 in order (optionally then the bull).
 * Variants (phase 14): jump by ring (double skips one number, treble two) or by value (to the number after what
 * you scored: T3 = 9 → 10); and how many bull points finish it (outer bull 1, bull 2).
 */
import { parseSegment, type Segment } from '@dft/core';
import type { GameMode, ModeSummary } from '../game-mode';

export interface AroundTheClockConfig {
  /** Which ring counts: any segment of the number, or only its double / treble. */
  readonly ring: 'any' | 'double' | 'treble';
  readonly includeBull: boolean;
  /** Play these targets in this order instead of 1–20 (25 = bull), e.g. your weak doubles from the training plan. */
  readonly targets?: readonly number[];
  /**
   * How far a hit takes you (ring 'any' only). 'step' (or absent): the next number. 'ring': single +1, double +2,
   * treble +3. 'value': the number after what you scored. Past 20: the bull (or done without it).
   */
  readonly jump?: 'step' | 'ring' | 'value';
  /** Bull points to finish (ring 'any'): outer bull 1, bull 2. Absent = 1: one bull of either kind. */
  readonly bulls?: number;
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
  /** Bull points so far on the bull (see `bulls`). */
  readonly bullPoints: number;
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

/**
 * The segment to aim at for a target: the big single (ring 'any'), double or treble, or the bull. In the jump
 * variants you choose your ring, so the aim is unknown (null) except at the bull.
 */
export function atcAim(target: number, ring: AroundTheClockConfig['ring'], jump?: AroundTheClockConfig['jump']): string | null {
  if (target === BULL_TARGET) return 'Bull';
  if (jump && jump !== 'step' && ring === 'any') return null;
  return ring === 'any' ? `S${target}` : `${ring === 'double' ? 'D' : 'T'}${target}`;
}

const jumpsIn = (c: AroundTheClockConfig) => c.ring === 'any' && !c.targets && (c.jump === 'ring' || c.jump === 'value');
const bullsNeeded = (c: AroundTheClockConfig) => (c.ring === 'any' ? Math.max(1, Math.floor(c.bulls ?? 1)) : 1);
/** After a number: the next one, or past 20 the bull (or done, null). */
const after = (c: AroundTheClockConfig, n: number) => (n <= 20 ? n : c.includeBull ? BULL_TARGET : null);

function nextTarget(c: AroundTheClockConfig, target: number, seg: Segment): number | null {
  const mult = seg.ring === 'T' ? 3 : seg.ring === 'D' ? 2 : 1;
  if (jumpsIn(c)) return after(c, c.jump === 'ring' ? target + mult : target * mult + 1);
  return after(c, target + 1);
}

/** Where a single, double or treble on `target` takes you in a jump variant (null = done); null for no jumps. */
export function atcJumps(c: AroundTheClockConfig, target: number): { single: number | null; double: number | null; treble: number | null } | null {
  if (!jumpsIn(c) || target === BULL_TARGET) return null;
  const n = (seg: string) => nextTarget(c, target, parseSegment(seg)!);
  return { single: n(`S${target}`), double: n(`D${target}`), treble: n(`T${target}`) };
}

/** Bull points a dart scores at the bull target (0 if it doesn't count). */
function bullValue(c: AroundTheClockConfig, seg: Segment): number {
  if (c.ring === 'double') return seg.ring === 'DB' ? 1 : 0;
  return seg.ring === 'DB' ? (bullsNeeded(c) > 1 ? 2 : 1) : seg.ring === 'SB' ? 1 : 0;
}

export { bullsNeeded as atcBullsNeeded };

export const aroundTheClock: GameMode<AroundTheClockConfig, AroundTheClockState, AroundTheClockEvent> & {
  readonly defaultConfig: AroundTheClockConfig;
} = {
  id: 'around-the-clock',
  name: 'Around the Clock',
  defaultConfig: Object.freeze({ ring: 'any', includeBull: true }),

  init: (config) => ({ config, target: config.targets ? config.targets[0] ?? null : 1, darts: 0, hits: 0, perTarget: [], dartsOnTarget: 0, bullPoints: 0 }),

  apply(s, e) {
    if (s.target === null || e.type !== 'dart') return s;
    const seg = parseSegment(e.hit);
    if (!seg) return s;
    const darts = s.darts + 1;
    const onTarget = s.dartsOnTarget + 1;
    if (!counts(seg, s.target, s.config.ring)) return { ...s, darts, dartsOnTarget: onTarget };
    // The bull may need more than one (outer 1, bull 2) before it is done.
    if (s.target === BULL_TARGET && !s.config.targets) {
      const bullPoints = s.bullPoints + bullValue(s.config, seg);
      if (bullPoints < bullsNeeded(s.config)) return { ...s, darts, hits: s.hits + 1, dartsOnTarget: onTarget, bullPoints };
      return { ...s, target: null, darts, hits: s.hits + 1, perTarget: [...s.perTarget, { target: s.target, darts: onTarget }], dartsOnTarget: 0, bullPoints };
    }
    const perTarget = [...s.perTarget, { target: s.target, darts: onTarget }];
    const next = s.config.targets
      ? s.config.targets[perTarget.length] ?? null
      : s.target === BULL_TARGET ? null : nextTarget(s.config, s.target, seg);
    return { ...s, target: next, darts, hits: s.hits + 1, perTarget, dartsOnTarget: 0 };
  },

  isFinished: (s) => s.target === null,

  summary(s): ModeSummary {
    return { rounds: s.perTarget.length, successes: s.hits, successRate: s.darts ? s.hits / s.darts : null, darts: s.darts };
  },
};
