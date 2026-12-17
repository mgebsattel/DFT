/** X01 dashboard numbers for "you" across sessions (the session's seat, else the first player), derived by replaying their events. */
import { canFinish, minDartsToFinish } from '@dft/core';
import { replay } from '../game-mode';
import { dartsIn, x01, type X01Config, type X01Event } from './x01';

export interface X01Stats {
  readonly legsPlayed: number;
  readonly legsWon: number;
  readonly darts: number;
  readonly points: number;
  /** Points per 3 darts. */
  readonly threeDartAverage: number | null;
  /** Average over the first 9 darts of each leg. */
  readonly first9Average: number | null;
  /** Darts thrown on a one-dart finish (e.g. 32, 40, 50). */
  readonly dartsAtDouble: number;
  readonly doublesHitRate: number | null;
  /** Legs won per visit that started on a finish. */
  readonly checkoutRate: number | null;
  readonly highestCheckout: number | null;
  readonly visits180: number;
}

export function x01Stats(sessions: readonly { config: X01Config; events: readonly unknown[]; seat?: number }[]): X01Stats {
  let legsPlayed = 0, legsWon = 0, darts = 0, points = 0, f9Darts = 0, f9Points = 0;
  let atDouble = 0, checkouts = 0, dartCheckouts = 0, finishVisits = 0, highest: number | null = null, v180 = 0;
  for (const s of sessions) {
    const state = replay(x01, s.config, s.events as X01Event[]);
    const out = s.config.outRule;
    legsPlayed += new Set(state.visits.map((v) => v.leg)).size;
    const legDarts = new Map<number, number>();
    for (const v of state.visits) {
      if (v.player !== (s.seat ?? 0)) continue;
      const n = dartsIn(v);
      const total = v.totalDarts !== undefined;
      darts += n;
      points += v.scored;
      if (v.scored === 180) v180++;
      // First 9: only the darts of this leg up to the 9th.
      const before = legDarts.get(v.leg) ?? 0;
      const take = Math.max(0, Math.min(n, 9 - before));
      if (take > 0) {
        f9Darts += take;
        if (total) {
          // A total has no single darts: count its points in proportion.
          f9Points += (v.scored * take) / n;
        } else {
          // Points of the first `take` darts: from the remaining scores recorded before each dart.
          const after = take < n ? v.before[take]! : v.result === 'bust' ? v.start : v.start - v.scored;
          f9Points += v.result === 'bust' && take === n ? 0 : v.start - after;
        }
      }
      legDarts.set(v.leg, before + n);
      for (const r of v.before) if (r >= 2 && r <= 170 && minDartsToFinish(r, out) === 1) atDouble++;
      if (canFinish(v.start, 3, out)) finishVisits++;
      if (v.result === 'checkout') {
        checkouts++;
        if (!total) dartCheckouts++; // darts at a double are only known dart by dart
        legsWon++;
        highest = Math.max(highest ?? 0, v.start);
      }
    }
  }
  return {
    legsPlayed, legsWon, darts, points,
    threeDartAverage: darts ? (points / darts) * 3 : null,
    first9Average: f9Darts ? (f9Points / f9Darts) * 3 : null,
    dartsAtDouble: atDouble,
    doublesHitRate: atDouble ? dartCheckouts / atDouble : null,
    checkoutRate: finishVisits ? checkouts / finishVisits : null,
    highestCheckout: highest,
    visits180: v180,
  };
}
