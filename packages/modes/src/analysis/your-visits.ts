/**
 * Your visits (phase 36): one list of what you threw in a session, visit by visit, the same for every mode. The finish
 * map, Insights, "Your finishes", the training plan, trends, compare and the visits page all read this, so a game
 * counts in every one of them or in none. A new mode with visits adds its case here.
 *
 * Only complete visits of yours at a real board: never a computer's or an opponent's, simulated darts or quiz answers.
 * Finishes in 6 or 9 darts are left out too: checking out over several visits is a different question.
 */
import { checkoutSolver, type OutRule, type ThrowModel } from '@dft/core';
import type { StoredSession } from '../calibration';
import { checkoutDrill, visitsPerFinish, type CheckoutDrillConfig, type DrillEvent } from '../checkout-drill/checkout-drill';
import type { FinishStat } from '../checkout-drill/stats';
import { effectiveEvents, replay } from '../game-mode';
import { cachedForSession } from '../session-cache';
import { finishDuel, type FinishDuelConfig, type FinishDuelEvent } from '../training/finish-duel';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneEvent } from '../training/one-twenty-one';
import { scoring, type ScoringConfig, type ScoringEvent } from '../training/scoring';
import { x01, type X01Config, type X01Event } from '../x01/x01';

export type VisitSource = 'trainer' | 'x01' | 'ladder' | 'duel' | 'scoring';

export interface YourVisit {
  readonly source: VisitSource;
  /** Score left before the visit; null in the scoring trainer. */
  readonly start: number | null;
  readonly checkedOut: boolean;
  /** The out rule it was played under; null in the scoring trainer. */
  readonly rule: OutRule | null;
  /** Darts you had for it (the checkout trainer can give 1 or 2). */
  readonly darts: number;
  /** Points scored (0 for a bust) in X01 and the scoring trainer; null elsewhere. */
  readonly points: number | null;
  /** X01 with a double or master in: the visit began before you were in. */
  readonly gettingIn: boolean;
}

export function yourVisits(s: StoredSession): readonly YourVisit[] {
  return cachedForSession(s, 'visits', () => yourVisitsOf(s));
}

function yourVisitsOf(s: StoredSession): YourVisit[] {
  const out: YourVisit[] = [];
  const add = (source: VisitSource, start: number | null, checkedOut: boolean, rule: OutRule | null, o: Partial<YourVisit> = {}) =>
    out.push({ source, start, checkedOut, rule, darts: 3, points: null, gettingIn: false, ...o });
  if (s.modeId === checkoutDrill.id) {
    const cfg = s.config as CheckoutDrillConfig;
    if (cfg.style !== 'board' || visitsPerFinish(cfg) > 1) return out;
    for (const r of replay(checkoutDrill, cfg, s.events as DrillEvent[]).history) {
      if (r.outcome !== 'skipped') add('trainer', r.score, r.outcome === 'checked-out', cfg.outRule, { darts: cfg.dartsPerVisit });
    }
  } else if (s.modeId === x01.id) {
    const cfg = s.config as X01Config;
    for (const v of replay(x01, cfg, s.events as X01Event[]).visits) {
      if (v.player !== (s.seat ?? 0) || v.result === 'open') continue;
      add('x01', v.start, v.result === 'checkout', cfg.outRule, {
        points: v.result === 'bust' ? 0 : v.scored, gettingIn: cfg.inRule !== 'straight' && v.start === cfg.startScore,
      });
    }
  } else if (s.modeId === finishDuel.id) {
    const cfg = s.config as FinishDuelConfig;
    for (const v of replay(finishDuel, cfg, s.events as FinishDuelEvent[]).visits) {
      if (v.player === 0) add('duel', v.start, v.result === 'checkout', cfg.outRule);
    }
  } else if (s.modeId === oneTwentyOne.id) {
    const cfg = s.config as OneTwentyOneConfig;
    let state = oneTwentyOne.init(cfg);
    for (const e of effectiveEvents<OneTwentyOneEvent>(s.events as OneTwentyOneEvent[])) {
      const before = state.current;
      if (!before) break;
      const done = state.history.length;
      state = oneTwentyOne.apply(state, e);
      if (e.type !== 'dart') continue;
      // A visit ends when the attempt is over (checked out or out of visits) or the next visit begins.
      if (state.history.length > done) add('ladder', before.visitStart, state.history.at(-1)!.checkedOut, cfg.outRule);
      else if (state.current && state.current.visit !== before.visit) add('ladder', before.visitStart, false, cfg.outRule);
    }
  } else if (s.modeId === scoring.id) {
    for (const v of replay(scoring, s.config as ScoringConfig, s.events as ScoringEvent[]).visits) {
      if (v.darts.length === 3) add('scoring', null, false, null, { points: v.total });
    }
  }
  return out;
}

/** Above this no visit can check out, so all its darts are scoring darts (as in Your legs). */
export const SCORING_ABOVE = 170;

/** Totals of your scoring visits: the scoring trainer's, or the X01 visits that start above 170 once you are in. */
export function scoringTotals(sessions: readonly StoredSession[], source: 'scoring' | 'x01'): number[] {
  return sessions.flatMap((s) => yourVisits(s)
    .filter((v) => v.source === source && (source === 'scoring' || (v.start! > SCORING_ABOVE && !v.gettingIn)))
    .map((v) => v.points!));
}

/**
 * Your finishes at the board from every mode, keyed by score, each with the checkout rate your scatter predicts for the
 * out rule and darts you played it with. That prediction is what makes X01 visits comparable: nobody checks out 170
 * often, so missing it is no weakness. `model` is the plain scatter, as for every measurement.
 */
export function boardFinishStats(sessions: readonly StoredSession[], model: ThrowModel): Record<number, FinishStat> {
  const acc = new Map<number, { n: number; made: number; expected: number }>();
  for (const s of sessions) {
    for (const v of yourVisits(s)) {
      if (v.start === null || v.start < 2 || v.start > SCORING_ABOVE) continue;
      const p = checkoutSolver(model, v.rule!).pFinish(v.start, v.darts);
      if (p <= 0) continue; // no finish with these darts
      let a = acc.get(v.start);
      if (!a) acc.set(v.start, (a = { n: 0, made: 0, expected: 0 }));
      a.n++;
      a.expected += p;
      if (v.checkedOut) a.made++;
    }
  }
  return Object.fromEntries([...acc].map(([score, a]) => [score, {
    score, attempts: a.n, successes: a.made, rate: a.made / a.n, expected: a.expected / a.n,
    quiz: { attempts: 0, successes: 0 }, board: { attempts: a.n, successes: a.made },
  }]));
}
