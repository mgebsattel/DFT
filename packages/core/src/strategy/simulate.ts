import type { Segment } from '../board/segment';
import { applyDart, type OutRule } from '../rules/x01-rules';
import { canFinish, type Route } from '../solver/enumerate';
import { missOutcomes, type MissOutcome } from './miss-model';

export type BranchResult = 'finished' | 'bust' | 'on-finish' | 'next-visit-finish' | 'no-finish';

export interface MissBranch {
  /** 0-based index of the dart in the route. Earlier darts are assumed to have hit. */
  readonly dartIndex: number;
  readonly aim: Segment;
  readonly outcome: MissOutcome;
  readonly remainingBefore: number;
  /** Score left after the miss (for a bust: the score at the start of the visit). */
  readonly leave: number;
  readonly dartsLeftAfter: number;
  readonly result: BranchResult;
  /** 1 = still checking out this visit, 0.25 = a finish for next visit, 0 = bust / no finish. */
  readonly value: number;
}

/** Value of a score you'll come back to next visit (heuristic for v1). */
export const NEXT_VISIT_VALUE = 0.25;
/** Value of a setup dart that went off the board but left the finish intact. */
export const WASTED_DART_VALUE = 0.5;

/** What happens after each typical miss of each dart of `route`, assuming the earlier darts hit. */
export function missBranches(route: Route, visitStart: number, dartsLeft: number, outRule: OutRule): MissBranch[] {
  const out: MissBranch[] = [];
  let rem = visitStart;
  route.forEach((aim, i) => {
    const after = dartsLeft - i - 1;
    for (const outcome of missOutcomes(aim)) {
      const r = applyDart(rem, outcome.segment, outRule);
      let leave = visitStart;
      let result: BranchResult;
      let value: number;
      if (r.kind === 'finished') {
        result = 'finished'; leave = 0; value = 1;
      } else if (r.kind === 'bust') {
        result = 'bust'; value = 0;
      } else {
        leave = r.remaining;
        if (after > 0 && canFinish(leave, after, outRule)) {
          result = 'on-finish';
          // A dart that scores nothing (off the board) is a wasted dart, even if the finish survives.
          value = outcome.segment.ring === 'MISS' && i < route.length - 1 ? WASTED_DART_VALUE : 1;
        }
        else if (canFinish(leave, 3, outRule)) { result = 'next-visit-finish'; value = NEXT_VISIT_VALUE; }
        else { result = 'no-finish'; value = 0; }
      }
      out.push({ dartIndex: i, aim, outcome, remainingBefore: rem, leave, dartsLeftAfter: after, result, value });
    }
    const hit = applyDart(rem, aim, outRule);
    if (hit.kind === 'continue') rem = hit.remaining;
  });
  return out;
}
