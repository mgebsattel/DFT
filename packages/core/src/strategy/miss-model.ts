import { neighbours } from '../board/board-layout';
import { BULL, D, MISS, NUMBERS, OUTER_BULL, S, T, type Segment } from '../board/segment';

export type MissKind = 'single' | 'neighbour' | 'outside' | 'bull' | 'treble' | 'wide';

/**
 * How often a dart aimed at each kind of target misses it (typical club player).
 * A big single is rarely missed; trebles, doubles and the bull usually are.
 * Replaced by a calibrated ThrowModel in phase 4.
 */
export const MISS_RATE: Readonly<Record<Segment['ring'], number>> = Object.freeze({
  S: 0.15, T: 0.65, D: 0.65, SB: 0.5, DB: 0.8, MISS: 1,
});

export interface MissOutcome {
  readonly segment: Segment;
  /** Relative likelihood among the misses of this target (weights sum to 1). */
  readonly weight: number;
  readonly kind: MissKind;
}

/**
 * Heuristic v1 miss model: the typical ways a dart aimed at `target` goes wrong.
 * It doesn't say how *likely* a miss is (that's the job of a later ThrowModel),
 * only where a miss tends to land, which is enough to judge how forgiving a route is.
 */
export function missOutcomes(target: Segment): readonly MissOutcome[] {
  switch (target.ring) {
    case 'T': {
      const [l, r] = neighbours(target.number!);
      return [
        { segment: S(target.number!), weight: 0.6, kind: 'single' },
        { segment: S(l), weight: 0.2, kind: 'neighbour' },
        { segment: S(r), weight: 0.2, kind: 'neighbour' },
      ];
    }
    case 'D': {
      const [l, r] = neighbours(target.number!);
      return [
        { segment: S(target.number!), weight: 0.45, kind: 'single' },
        { segment: MISS, weight: 0.45, kind: 'outside' },
        { segment: D(l), weight: 0.05, kind: 'neighbour' },
        { segment: D(r), weight: 0.05, kind: 'neighbour' },
      ];
    }
    case 'S': {
      const [l, r] = neighbours(target.number!);
      return [
        { segment: S(l), weight: 0.45, kind: 'neighbour' },
        { segment: S(r), weight: 0.45, kind: 'neighbour' },
        { segment: T(target.number!), weight: 0.1, kind: 'treble' },
      ];
    }
    case 'SB':
      return [
        { segment: BULL, weight: 0.2, kind: 'bull' },
        ...NUMBERS.map((n) => ({ segment: S(n), weight: 0.8 / 20, kind: 'wide' as const })),
      ];
    case 'DB':
      return [
        { segment: OUTER_BULL, weight: 0.6, kind: 'bull' },
        ...NUMBERS.map((n) => ({ segment: S(n), weight: 0.4 / 20, kind: 'wide' as const })),
      ];
    case 'MISS':
      return [];
  }
}
