/**
 * Where to aim for points (phase 12): expected points of a dart at an aim, from the throw model.
 * With a tight throw T20 scores most; with more scatter T19, and wider still the lower left of the board
 * (T16, T7), where the neighbours are high numbers too.
 */
import { ALL_TARGETS, label, scoreOf, type Segment } from '../board/segment';
import type { ThrowModel } from './throw-model';

/** Expected points of one dart at `aim`. */
export function expectedPoints(aim: Segment, model: ThrowModel): number {
  return model.outcomes(aim).reduce((n, o) => n + o.p * scoreOf(o.segment), 0);
}

export interface ScoringAim {
  readonly aim: string;
  readonly perDart: number;
  /** Three darts. */
  readonly perVisit: number;
}

const cache = new Map<string, readonly ScoringAim[]>();

/** Every treble and the bull, most points per visit first. */
export function bestScoringAims(model: ThrowModel): readonly ScoringAim[] {
  const hit = cache.get(model.id);
  if (hit) return hit;
  const out = ALL_TARGETS.filter((t) => t.ring === 'T' || t.ring === 'DB')
    .map((t) => {
      const perDart = expectedPoints(t, model);
      return { aim: label(t), perDart, perVisit: perDart * 3 };
    })
    .sort((a, b) => b.perVisit - a.perVisit);
  cache.set(model.id, out);
  return out;
}
