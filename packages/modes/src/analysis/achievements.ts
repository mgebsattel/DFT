/**
 * Achievements (phase 41): counters over everything you threw at a board. Four of them: visits made of the big trebles and
 * the inner bull, checkouts of 100 and more, 501 legs in 9 to 18 darts, and checkouts with two doubles in a row.
 *
 * It has its own list of visits, wider than `yourVisits`: here Cricket, set-up drills and finishes over several visits
 * count too, because nothing is compared with a prediction. Never simulated darts, a computer's or an opponent's.
 */
import { ALL_TARGETS, finishPool, isDouble, label, parseSegment, scoreOf } from '@dft/core';
import type { StoredSession } from '../calibration';
import { checkoutDrill, type CheckoutDrillConfig, type DrillEvent } from '../checkout-drill/checkout-drill';
import { effectiveEvents, replay, type GameMode } from '../game-mode';
import { cachedForSession } from '../session-cache';
import { setupDrill, type SetupDrillConfig, type SetupEvent } from '../setup-drill/setup-drill';
import { cricket, type CricketConfig, type CricketEvent } from '../training/cricket';
import { finishDuel, type FinishDuelConfig, type FinishDuelEvent } from '../training/finish-duel';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneEvent } from '../training/one-twenty-one';
import { scoring, type ScoringConfig, type ScoringEvent } from '../training/scoring';
import { dartsIn, x01, type X01Config, type X01Event } from '../x01/x01';

/** The targets of the combinations, in the order they are written. */
export const COMBO_TARGETS = ['T20', 'T19', 'T18', 'T17', 'T16', 'Bull'] as const;
/** Checkouts from here up are high finishes. */
export const HIGH_FINISH = 100;
export const LEG_DARTS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;

export interface Combo { readonly darts: readonly string[]; readonly points: number; readonly count: number }

export interface Achievements {
  /** All 56 combinations, the highest first, also those you haven't thrown. */
  readonly combos: readonly Combo[];
  /** Every finish from 100 that double out allows (and others you made under another rule), the highest first. */
  readonly high: readonly { readonly score: number; readonly count: number }[];
  readonly highTotal: number;
  readonly highest: number | null;
  /** 501, double out: legs you won in 9 to 18 darts. */
  readonly legs: readonly { readonly darts: number; readonly count: number }[];
  /** Fewest darts for a 501 leg, also above 18. */
  readonly bestLeg: number | null;
  /** The last two darts of checkouts that ended on two doubles, most often first. */
  readonly doubles: readonly { readonly darts: readonly string[]; readonly count: number }[];
  readonly doublesTotal: number;
  /** Visits entered as a total whose single darts stay unknown: missing from combinations and double/double. */
  readonly totals: number;
}

interface BoardVisit {
  readonly start: number | null;
  /** Null: entered as a total that several sets of darts make. */
  readonly darts: readonly string[] | null;
  readonly checkedOut: boolean;
}
interface SessionFacts { readonly visits: readonly BoardVisit[]; readonly legs: readonly number[] }

const rank = (hit: string) => COMBO_TARGETS.indexOf(hit as (typeof COMBO_TARGETS)[number]);
/** "T20 T19 Bull" for a visit of these targets in any order; null for any other visit. */
function comboKey(darts: readonly string[]): string | null {
  if (darts.length !== 3 || darts.some((h) => rank(h) < 0)) return null;
  return [...darts].sort((a, b) => rank(a) - rank(b)).join(' ');
}

const points = (hit: string) => scoreOf(parseSegment(hit)!);
const COMBOS = COMBO_TARGETS.flatMap((a, i) => COMBO_TARGETS.slice(i).flatMap((b, j) => COMBO_TARGETS.slice(i + j).map((c) => [a, b, c])))
  .map((darts) => ({ darts, points: darts.reduce((n, h) => n + points(h), 0) }))
  .sort((a, b) => b.points - a.points);

/** Totals that only one set of three darts makes, when it is one of the combinations: 180, 177, 170 … */
let certain: Map<number, readonly string[]> | null = null;
function dartsOfTotal(total: number): readonly string[] | null {
  if (!certain) {
    const ways = new Map<number, number>();
    const all = ALL_TARGETS.map(scoreOf);
    // From the lowest combination up; a miss can't be part of those (two darts make 120 at most).
    for (let i = 0; i < all.length; i++) for (let j = i; j < all.length; j++) for (let k = j; k < all.length; k++) {
      const n = all[i]! + all[j]! + all[k]!;
      if (n > 120) ways.set(n, (ways.get(n) ?? 0) + 1);
    }
    certain = new Map(COMBOS.filter((c) => ways.get(c.points) === 1).map((c) => [c.points, c.darts]));
  }
  return certain.get(total) ?? null;
}

/** Visits of a mode that keeps only the darts of a whole attempt: cut where its visit or its attempt ends. */
function stepped<C, S, E extends { type: string }>(mode: GameMode<C, S, E>, config: C, events: readonly unknown[], at: (s: S) => { visit: number; start: number; done: number; out: boolean } | null): BoardVisit[] {
  const out: BoardVisit[] = [];
  let state = mode.init(config);
  let darts: string[] = [];
  for (const e of effectiveEvents<E>(events as E[])) {
    const before = at(state);
    const next = mode.apply(state, e as Parameters<typeof mode.apply>[1]);
    if (next === state) continue;
    state = next;
    const after = at(state);
    if (!before || !after) break;
    const hit = e.type === 'dart' ? parseSegment((e as unknown as { hit: string }).hit) : null;
    if (hit) darts.push(label(hit));
    if (after.done === before.done && after.visit === before.visit) continue;
    if (hit) out.push({ start: before.start, darts, checkedOut: after.done > before.done && after.out });
    darts = [];
  }
  return out;
}

function factsOf(s: StoredSession): SessionFacts {
  const seat = s.seat ?? 0;
  const none: SessionFacts = { visits: [], legs: [] };
  switch (s.modeId) {
    case x01.id: {
      const cfg = s.config as X01Config;
      const mine = replay(x01, cfg, s.events as X01Event[]).visits.filter((v) => v.player === seat && v.result !== 'open');
      const thrown = new Map<number, number>();
      const legs: number[] = [];
      for (const v of mine) {
        const n = (thrown.get(v.leg) ?? 0) + dartsIn(v);
        thrown.set(v.leg, n);
        if (v.result === 'checkout' && cfg.startScore === 501 && cfg.outRule === 'double') legs.push(n);
      }
      return {
        legs,
        visits: mine.map((v) => ({
          start: v.start, checkedOut: v.result === 'checkout',
          darts: v.totalDarts === undefined ? v.darts : v.totalDarts === 3 ? dartsOfTotal(v.scored) : null,
        })),
      };
    }
    case finishDuel.id:
      return { ...none, visits: replay(finishDuel, s.config as FinishDuelConfig, s.events as FinishDuelEvent[]).visits
        .filter((v) => v.player === 0).map((v) => ({ start: v.start, darts: v.darts, checkedOut: v.result === 'checkout' })) };
    case scoring.id:
      return { ...none, visits: replay(scoring, s.config as ScoringConfig, s.events as ScoringEvent[]).visits
        .map((v) => ({ start: null, darts: v.darts.map((x) => x.hit), checkedOut: false })) };
    case cricket.id: {
      const visits: BoardVisit[] = [];
      let state = cricket.init(s.config as CricketConfig);
      for (const e of effectiveEvents<CricketEvent>(s.events as CricketEvent[])) {
        const last = state.lastVisit;
        state = cricket.apply(state, e);
        if (state.lastVisit !== last && state.lastVisit?.player === seat) visits.push({ start: null, darts: state.lastVisit.darts, checkedOut: false });
        if (state.winner !== null) {
          if (state.winner === seat) visits.push({ start: null, darts: state.visitDarts, checkedOut: false });
          break;
        }
      }
      return { ...none, visits };
    }
    case oneTwentyOne.id: {
      let last = { visit: 1, start: 0 };
      return { ...none, visits: stepped(oneTwentyOne, s.config as OneTwentyOneConfig, s.events, (st) => {
        if (st.current) last = { visit: st.current.visit, start: st.current.visitStart };
        return { ...last, done: st.history.length, out: !!st.history.at(-1)?.checkedOut };
      }) };
    }
    case checkoutDrill.id: {
      const cfg = s.config as CheckoutDrillConfig;
      if (cfg.style !== 'board') return none;
      return { ...none, visits: stepped(checkoutDrill, cfg, s.events as DrillEvent[], (st) => (
        { visit: st.current?.visit ?? 1, start: st.current?.visitStart ?? st.current?.score ?? 0, done: st.history.length, out: st.history.at(-1)?.outcome === 'checked-out' }
      )) };
    }
    case setupDrill.id: {
      const cfg = s.config as SetupDrillConfig;
      if (cfg.style !== 'board') return none;
      return { ...none, visits: stepped(setupDrill, cfg, s.events as SetupEvent[], (st) => (
        { visit: 1, start: st.current?.start ?? 0, done: st.history.length, out: st.history.at(-1)?.outcome === 'checked-out' }
      )) };
    }
    default: return none;
  }
}

const bump = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);

export function achievements(sessions: readonly StoredSession[], o: { /** Leave practice and other games out. */ readonly only?: 'x01' } = {}): Achievements {
  const combos = new Map<string, number>(), high = new Map<number, number>(), legs = new Map<number, number>(), doubles = new Map<string, number>();
  let totals = 0;
  for (const s of sessions) {
    if (o.only && s.modeId !== o.only) continue;
    const facts = cachedForSession(s, 'achievements', () => factsOf(s));
    for (const n of facts.legs) bump(legs, n);
    for (const v of facts.visits) {
      if (v.checkedOut && v.start! >= HIGH_FINISH) bump(high, v.start!);
      if (!v.darts) { totals++; continue; }
      const key = comboKey(v.darts);
      if (key) bump(combos, key);
      const end = v.darts.slice(-2);
      if (v.checkedOut && end.length === 2 && end.every((h) => isDouble(parseSegment(h)!))) bump(doubles, end.join(' '));
    }
  }
  const sum = (m: Map<unknown, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  const finishes = new Set([...finishPool({ min: HIGH_FINISH, max: 170 }), ...high.keys()]);
  return {
    combos: COMBOS.map((c) => ({ ...c, count: combos.get(c.darts.join(' ')) ?? 0 })),
    high: [...finishes].sort((a, b) => b - a).map((score) => ({ score, count: high.get(score) ?? 0 })),
    highTotal: sum(high),
    highest: high.size ? Math.max(...high.keys()) : null,
    legs: LEG_DARTS.map((darts) => ({ darts, count: legs.get(darts) ?? 0 })),
    bestLeg: legs.size ? Math.min(...legs.keys()) : null,
    doubles: [...doubles].map(([k, count]) => ({ darts: k.split(' '), count })).sort((a, b) => b.count - a.count || points(b.darts[0]!) - points(a.darts[0]!)),
    doublesTotal: sum(doubles),
    totals,
  };
}
