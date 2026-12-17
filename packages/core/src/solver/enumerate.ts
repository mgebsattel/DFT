import { ALL_TARGETS, label, scoreOf, type Segment } from '../board/segment';
import { applyDart, isFinishingSegment, type OutRule } from '../rules/x01-rules';

/** A planned sequence of aims that checks out if every dart hits. The last target finishes. */
export type Route = readonly Segment[];

export const formatRoute = (r: Route): string => r.map(label).join(' ');

const routeCache = new Map<string, readonly Route[]>();
const finishersCache = new Map<OutRule, Map<number, Segment[]>>();

function finishersByScore(outRule: OutRule): Map<number, Segment[]> {
  let m = finishersCache.get(outRule);
  if (!m) {
    m = new Map();
    for (const t of ALL_TARGETS) {
      if (!isFinishingSegment(t, outRule)) continue;
      const list = m.get(scoreOf(t)) ?? [];
      list.push(t);
      m.set(scoreOf(t), list);
    }
    finishersCache.set(outRule, m);
  }
  return m;
}

/**
 * Every legal route that checks out `remaining` with at most `dartsLeft` darts.
 * Setup darts must leave a finishable score (no bust, no early finish). Order matters:
 * T20 S10 D16 and S10 T20 D16 are different routes (they react differently to misses).
 */
export function enumerateRoutes(remaining: number, dartsLeft: number, outRule: OutRule = 'double'): readonly Route[] {
  if (!Number.isInteger(remaining) || remaining < 1 || dartsLeft < 1) return [];
  const key = `${remaining}|${dartsLeft}|${outRule}`;
  const cached = routeCache.get(key);
  if (cached) return cached;

  const finishers = finishersByScore(outRule);
  const out: Route[] = [];
  const walk = (rem: number, left: number, prefix: Segment[]): void => {
    for (const f of finishers.get(rem) ?? []) out.push(Object.freeze([...prefix, f]));
    if (left <= 1) return;
    for (const t of ALL_TARGETS) {
      const r = applyDart(rem, t, outRule);
      if (r.kind === 'continue') walk(r.remaining, left - 1, [...prefix, t]);
    }
  };
  walk(remaining, Math.min(dartsLeft, 3), []);

  const frozen = Object.freeze(out);
  routeCache.set(key, frozen);
  return frozen;
}

const minDartsCache = new Map<OutRule, Map<number, number>>();

/** Fewest darts needed to check out `remaining` (1–3), or Infinity if it can't be done in one visit. */
export function minDartsToFinish(remaining: number, outRule: OutRule = 'double'): number {
  let table = minDartsCache.get(outRule);
  if (!table) {
    table = new Map();
    minDartsCache.set(outRule, table);
  }
  const hit = table.get(remaining);
  if (hit !== undefined) return hit;

  let result = Infinity;
  if (remaining >= 1 && remaining <= 180) {
    const finishers = finishersByScore(outRule);
    if (finishers.has(remaining)) result = 1;
    else {
      for (const t of ALL_TARGETS) {
        const r = applyDart(remaining, t, outRule);
        if (r.kind !== 'continue') continue;
        if (finishers.has(r.remaining)) { result = 2; break; }
        if (result > 3) {
          for (const u of ALL_TARGETS) {
            const r2 = applyDart(r.remaining, u, outRule);
            if (r2.kind === 'continue' && finishers.has(r2.remaining)) { result = 3; break; }
          }
        }
      }
    }
  }
  table.set(remaining, result);
  return result;
}

export const canFinish = (remaining: number, dartsLeft: number, outRule: OutRule = 'double'): boolean =>
  minDartsToFinish(remaining, outRule) <= dartsLeft;

/** Highest score that can be checked out with `darts` darts (derived, not hardcoded). */
export function maxCheckout(outRule: OutRule = 'double', darts = 3): number {
  for (let r = 180; r >= 1; r--) if (canFinish(r, darts, outRule)) return r;
  return 0;
}

/** Scores up to the maximum checkout that have no checkout in `darts` darts (159, 162, … for double out). */
export function bogeyNumbers(outRule: OutRule = 'double', darts = 3): number[] {
  const max = maxCheckout(outRule, darts);
  const out: number[] = [];
  for (let r = 2; r <= max; r++) if (!canFinish(r, darts, outRule)) out.push(r);
  return out;
}

export interface FinishPickOptions {
  min: number;
  max: number;
  /** Only offer scores that can actually be checked out with `dartsLeft` darts. Default true. */
  excludeBogeys?: boolean;
  dartsLeft?: number;
  outRule?: OutRule;
  /** Visits of `dartsLeft` darts allowed to finish (default 1); 2 or 3 visits of 3 = a 6- or 9-dart finish. */
  visits?: number;
}

/** Every total three darts can score (0–180; 179, 178, 176, … are impossible). */
export const VISIT_SCORES: readonly number[] = (() => {
  const singles = [...new Set(ALL_TARGETS.map(scoreOf)), 0];
  const out = new Set<number>();
  for (const a of singles) for (const b of singles) for (const c of singles) out.add(a + b + c);
  return [...out].sort((x, y) => y - x);
})();

const VISIT_SET = new Set(VISIT_SCORES);
/** Can three darts score exactly this total? (0–180 except 163, 166, 169, 172, 173, 175, 176, 178, 179) */
export const isVisitScore = (total: number): boolean => VISIT_SET.has(total);

const withinCache = new Map<string, boolean>();
/**
 * Can `remaining` be checked out within `visits` visits of 3 darts? The last visit checks out (`canFinish`); every
 * visit before it scores a total three darts can make and leaves a score that can still be finished.
 */
export function finishableWithin(remaining: number, visits: number, outRule: OutRule = 'double'): boolean {
  if (visits <= 1) return canFinish(remaining, 3, outRule);
  const key = `${remaining}|${visits}|${outRule}`;
  const hit = withinCache.get(key);
  if (hit !== undefined) return hit;
  const min = outRule === 'straight' ? 1 : 2;
  let ok = canFinish(remaining, 3, outRule);
  for (const s of VISIT_SCORES) {
    if (ok) break;
    const left = remaining - s;
    if (s > 0 && left >= min) ok = finishableWithin(left, visits - 1, outRule);
  }
  withinCache.set(key, ok);
  return ok;
}

/** All scores a drill with these options can ask for. */
export function finishPool(o: FinishPickOptions): number[] {
  const darts = o.dartsLeft ?? 3;
  const outRule = o.outRule ?? 'double';
  const lo = Math.max(o.min, 1);
  const out: number[] = [];
  for (let r = lo; r <= o.max; r++) {
    const finishable = (o.visits ?? 1) > 1 ? finishableWithin(r, o.visits!, outRule) : canFinish(r, darts, outRule);
    if ((o.excludeBogeys ?? true) ? finishable : r >= 2) out.push(r);
  }
  return out;
}

/** Random finish in a range. `rng` is injectable for tests and reproducible sessions. */
export function pickFinish(o: FinishPickOptions, rng: () => number = Math.random): number {
  const pool = finishPool(o);
  if (pool.length === 0) throw new RangeError(`No finishes between ${o.min} and ${o.max}`);
  return pool[Math.floor(rng() * pool.length)]!;
}
