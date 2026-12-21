/**
 * Simulated darts (phase 20, also the computer opponent): where a dart aimed at a target lands, drawn from a throw
 * model with a seeded random number.
 */
import { MISS, label, parseSegment, type Segment, type ThrowModel } from '@dft/core';
import { nextRandom } from './rng';

/** The segment a dart aimed at `aim` lands in, for a uniform random number u in [0, 1). */
export function sampleSegment(model: ThrowModel, aim: Segment, u: number): Segment {
  const out = model.outcomes(aim);
  for (const o of out) {
    if ((u -= o.p) <= 0) return o.segment;
  }
  return out[out.length - 1]?.segment ?? MISS;
}

/** A random number for one dart of a session: fixed by the seed, the round and the dart, so undo can't re-roll it. */
export function dartRandom(seed: number, round: number, dart: number): number {
  return nextRandom(((seed >>> 0) * 7919 + round * 104729 + dart * 15485863) >>> 0).value;
}

/** Where a dart aimed at `aim` (a label) lands with `model`, as a label. */
export function sampleLabel(model: ThrowModel, aim: string, u: number): string {
  const seg = parseSegment(aim);
  if (!seg || seg === MISS) throw new RangeError(`Can't aim at ${aim}`);
  return label(sampleSegment(model, seg, u));
}
