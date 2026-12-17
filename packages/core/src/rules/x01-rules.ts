import { isDouble, isTreble, scoreOf, type Segment } from '../board/segment';

export type InRule = 'straight' | 'double' | 'master';
export type OutRule = 'double' | 'master' | 'straight';

export interface X01Rules {
  readonly startScore: number;
  readonly inRule: InRule;
  readonly outRule: OutRule;
}

export const DEFAULT_RULES: X01Rules = Object.freeze({ startScore: 501, inRule: 'straight', outRule: 'double' });

/** Can this segment be the last dart of a leg under the given out rule? */
export function isFinishingSegment(s: Segment, outRule: OutRule): boolean {
  switch (outRule) {
    case 'double': return isDouble(s);
    case 'master': return isDouble(s) || isTreble(s);
    case 'straight': return scoreOf(s) > 0;
  }
}

/** Smallest remaining score that can still be finished (1 can't be finished on a double). */
export function minFinishable(outRule: OutRule): number {
  return outRule === 'straight' ? 1 : 2;
}

export type DartResult =
  | { readonly kind: 'continue'; readonly remaining: number }
  | { readonly kind: 'finished' }
  /** The visit ends; the score goes back to what it was at the start of the visit. */
  | { readonly kind: 'bust' };

/** Apply one dart to a remaining score. */
export function applyDart(remaining: number, s: Segment, outRule: OutRule): DartResult {
  const next = remaining - scoreOf(s);
  if (next < 0) return { kind: 'bust' };
  if (next === 0) return isFinishingSegment(s, outRule) ? { kind: 'finished' } : { kind: 'bust' };
  if (next < minFinishable(outRule)) return { kind: 'bust' };
  return { kind: 'continue', remaining: next };
}
