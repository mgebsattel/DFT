/**
 * The finish map (phase 16): every finish 2–170 with how often you check it out in one visit, against what a player
 * with your scatter would, plus how well you know its route (quiz).
 *
 * Visits come from one-visit checkout drills at the board, your own X01 and finish duel visits that start on a finish,
 * and every visit of the 121 ladder.
 */
import { canFinish, checkoutSolver, type OutRule, type ThrowModel } from '@dft/core';
import type { StoredSession } from '../calibration';
import { checkoutDrill, roundCredit, visitsPerFinish, type CheckoutDrillConfig, type DrillEvent } from '../checkout-drill/checkout-drill';
import { effectiveEvents, replay } from '../game-mode';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneEvent } from '../training/one-twenty-one';
import { finishDuel, type FinishDuelConfig, type FinishDuelEvent } from '../training/finish-duel';
import { x01, type X01Config, type X01Event } from '../x01/x01';

/** Visits needed before a finish gets a verdict. */
export const MIN_MAP_VISITS = 3;
/** How far (in standard deviations) your checkouts must be from the expected count to count as better or worse. */
export const MAP_Z = 1.5;

export type MapVerdict = 'better' | 'expected' | 'worse' | 'few' | 'none' | 'no-finish';
export type QuizVerdict = 'good' | 'ok' | 'weak' | 'none';

export interface FinishCell {
  readonly score: number;
  /** A 3-dart finish exists. */
  readonly finishable: boolean;
  /** One-visit attempts at the board, and where they came from. */
  readonly board: { readonly visits: number; readonly checkouts: number; readonly trainer: number; readonly x01: number; readonly ladder: number; readonly duel: number };
  /** P(checkout in one visit) for a player with this scatter; null if there is no finish. */
  readonly expected: number | null;
  readonly verdict: MapVerdict;
  /** Quiz rounds and their credit (a close route counts part). */
  readonly quiz: { readonly attempts: number; readonly credit: number };
  readonly quizVerdict: QuizVerdict;
}

interface Acc { visits: number; checkouts: number; trainer: number; x01: number; ladder: number; duel: number; quiz: number; credit: number }

function verdictOf(visits: number, checkouts: number, p: number | null): MapVerdict {
  if (p === null) return 'no-finish';
  if (visits === 0) return 'none';
  if (visits < MIN_MAP_VISITS) return 'few';
  const sd = Math.sqrt(visits * p * (1 - p));
  const z = sd > 0 ? (checkouts - visits * p) / sd : 0;
  return z >= MAP_Z ? 'better' : z <= -MAP_Z ? 'worse' : 'expected';
}

function quizVerdictOf(attempts: number, credit: number): QuizVerdict {
  if (!attempts) return 'none';
  const r = (credit + 1) / (attempts + 2); // pulled toward 50% with few rounds
  return r >= 0.75 ? 'good' : r >= 0.5 ? 'ok' : 'weak';
}

/** The map for these sessions; `model` should be the plain scatter (what you'd hit without your measured doubles). */
export function finishMap(sessions: readonly StoredSession[], model: ThrowModel, outRule: OutRule = 'double'): FinishCell[] {
  const acc = new Map<number, Acc>();
  const at = (n: number) => {
    let a = acc.get(n);
    if (!a) acc.set(n, (a = { visits: 0, checkouts: 0, trainer: 0, x01: 0, ladder: 0, duel: 0, quiz: 0, credit: 0 }));
    return a;
  };
  const visit = (start: number, checkedOut: boolean, from: 'trainer' | 'x01' | 'ladder' | 'duel') => {
    if (start < 2 || start > 170) return;
    const a = at(start);
    a.visits++;
    a[from]++;
    if (checkedOut) a.checkouts++;
  };

  for (const s of sessions) {
    if (s.modeId === checkoutDrill.id) {
      const cfg = s.config as CheckoutDrillConfig;
      if (cfg.outRule !== outRule || visitsPerFinish(cfg) > 1 || cfg.style === 'sim') continue;
      for (const r of replay(checkoutDrill, cfg, s.events as DrillEvent[]).history) {
        if (r.outcome === 'skipped') continue;
        if (cfg.style === 'board') visit(r.score, r.outcome === 'checked-out', 'trainer');
        else { const a = at(r.score); a.quiz++; a.credit += roundCredit(r); }
      }
    } else if (s.modeId === x01.id) {
      const cfg = s.config as X01Config;
      if (cfg.outRule !== outRule) continue;
      const seat = s.seat ?? 0;
      for (const v of replay(x01, cfg, s.events as X01Event[]).visits) {
        if (v.player === seat && v.result !== 'open' && canFinish(v.start, 3, outRule)) visit(v.start, v.result === 'checkout', 'x01');
      }
    } else if (s.modeId === finishDuel.id) {
      const cfg = s.config as FinishDuelConfig;
      if (cfg.outRule !== outRule) continue;
      for (const v of replay(finishDuel, cfg, s.events as FinishDuelEvent[]).visits) {
        if (v.player === 0 && canFinish(v.start, 3, outRule)) visit(v.start, v.result === 'checkout', 'duel');
      }
    } else if (s.modeId === oneTwentyOne.id) {
      const cfg = s.config as OneTwentyOneConfig;
      if (cfg.outRule !== outRule) continue;
      let state = oneTwentyOne.init(cfg);
      for (const e of effectiveEvents<OneTwentyOneEvent>(s.events as OneTwentyOneEvent[])) {
        const before = state.current;
        if (!before) break;
        const done = state.history.length;
        state = oneTwentyOne.apply(state, e);
        if (e.type !== 'dart') continue;
        // A visit ends when the attempt is over (checked out or out of visits) or the next visit begins.
        if (state.history.length > done) visit(before.visitStart, state.history.at(-1)!.checkedOut, 'ladder');
        else if (state.current && state.current.visit !== before.visit) visit(before.visitStart, false, 'ladder');
      }
    }
  }

  const solver = checkoutSolver(model, outRule);
  const cells: FinishCell[] = [];
  for (let n = 2; n <= 170; n++) {
    const finishable = canFinish(n, 3, outRule);
    const a = acc.get(n);
    const expected = finishable ? solver.pFinish(n, 3) : null;
    const board = { visits: a?.visits ?? 0, checkouts: a?.checkouts ?? 0, trainer: a?.trainer ?? 0, x01: a?.x01 ?? 0, ladder: a?.ladder ?? 0, duel: a?.duel ?? 0 };
    cells.push({
      score: n, finishable, board, expected,
      verdict: verdictOf(board.visits, board.checkouts, expected),
      quiz: { attempts: a?.quiz ?? 0, credit: a?.credit ?? 0 },
      quizVerdict: finishable ? quizVerdictOf(a?.quiz ?? 0, a?.credit ?? 0) : 'none',
    });
  }
  return cells;
}

export interface MapRange {
  readonly from: number;
  readonly to: number;
  readonly visits: number;
  readonly checkouts: number;
  /** Checkouts a player with your scatter would expect from the same visits. */
  readonly expected: number;
  readonly verdict: MapVerdict;
  readonly quiz: { readonly attempts: number; readonly credit: number };
}

/** Totals for the finishes from `from` to `to`. */
export function mapRange(cells: readonly FinishCell[], from: number, to: number): MapRange {
  const inRange = cells.filter((c) => c.score >= from && c.score <= to && c.finishable);
  const visits = inRange.reduce((n, c) => n + c.board.visits, 0);
  const checkouts = inRange.reduce((n, c) => n + c.board.checkouts, 0);
  const expected = inRange.reduce((n, c) => n + c.board.visits * (c.expected ?? 0), 0);
  const variance = inRange.reduce((n, c) => n + c.board.visits * (c.expected ?? 0) * (1 - (c.expected ?? 0)), 0);
  const z = variance > 0 ? (checkouts - expected) / Math.sqrt(variance) : 0;
  const verdict: MapVerdict = !inRange.length ? 'no-finish' : !visits ? 'none' : visits < MIN_MAP_VISITS ? 'few' : z >= MAP_Z ? 'better' : z <= -MAP_Z ? 'worse' : 'expected';
  return {
    from, to, visits, checkouts, expected, verdict,
    quiz: { attempts: inRange.reduce((n, c) => n + c.quiz.attempts, 0), credit: inRange.reduce((n, c) => n + c.quiz.credit, 0) },
  };
}

/**
 * Selection weights for practising a range, the finishes you do worst at most often. Every finish in the range gets
 * some weight, so ones you haven't tried still come up. Board: your checkouts against the expected; quiz: your credit.
 */
export function mapPracticeWeights(cells: readonly FinishCell[], from: number, to: number, layer: 'board' | 'quiz'): Record<number, number> {
  const out: Record<number, number> = {};
  for (const c of cells) {
    if (c.score < from || c.score > to || !c.finishable) continue;
    let weakness: number;
    if (layer === 'quiz') {
      weakness = c.quiz.attempts ? 1 - (c.quiz.credit + 1) / (c.quiz.attempts + 2) : -1;
    } else {
      const p = c.expected ?? 0;
      // Your rate, pulled toward the expected with 5 visits, as a share of the expected.
      weakness = c.board.visits && p > 0 ? 1 - Math.min(2, (c.board.checkouts + 5 * p) / (c.board.visits + 5) / p) / 2 : -1;
    }
    out[c.score] = weakness < 0 ? 0.5 : Math.round((0.3 + 6 * weakness ** 2) * 100) / 100;
  }
  return out;
}
