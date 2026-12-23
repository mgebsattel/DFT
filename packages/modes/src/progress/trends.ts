/**
 * Weekly trends (phase 17): one entry per week (Monday to Sunday) for the charts. Weeks without darts stay in the
 * series with empty values, so gaps show as gaps.
 */
import type { ThrowModel } from '@dft/core';
import { doublesReport } from '../analysis/doubles';
import { finishMap, mapRange } from '../analysis/finishes';
import { scoringTotals } from '../analysis/your-visits';
import { replay } from '../game-mode';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneEvent } from '../training/one-twenty-one';
import { scoring, scoringSummary, type ScoringConfig, type ScoringEvent } from '../training/scoring';
import { addDays, trainingDays, weekStart, type DatedSession } from './progress';

/** Darts a week needs before its scoring average or doubles rate is plotted. */
export const MIN_TREND_DARTS = 30;
/** One-visit checkout attempts a week needs before its checkout rate is plotted. */
export const MIN_TREND_VISITS = 5;

export interface TrendWeek {
  /** Monday of the week, YYYY-MM-DD. */
  readonly week: string;
  /** Days you trained that week. */
  readonly days: number;
  /** Ids of the sessions started that week. */
  readonly sessions: readonly string[];
  /** Scoring-trainer three-dart average (null below MIN_TREND_DARTS); null when there were no scoring darts. */
  readonly scoring: { readonly average: number | null; readonly darts: number } | null;
  /** X01 three-dart average over visits that start above 170 (phase 36), same rule; null when there were none. */
  readonly x01Scoring: { readonly average: number | null; readonly darts: number } | null;
  /** Hit rate on darts aimed at doubles, every mode. */
  readonly doubles: { readonly rate: number | null; readonly darts: number } | null;
  /** One-visit checkouts at the board (trainer, X01, 121, duel) and what your scatter predicts for the same finishes. */
  readonly checkout: { readonly visits: number; readonly checkouts: number; readonly rate: number | null; readonly expected: number | null } | null;
  /** Highest 121 target checked out that week. */
  readonly ladder: number | null;
}

export interface TrendOptions {
  readonly today: string;
  readonly dayOf: (ts: number) => string;
  /** The plain scatter model, for doubles and the predicted checkout rate. */
  readonly model: ThrowModel;
  /** How many weeks, ending with this one. Default 12. */
  readonly weeks?: number;
}

export function weeklyTrends(sessions: readonly DatedSession[], o: TrendOptions): TrendWeek[] {
  const count = o.weeks ?? 12;
  const last = weekStart(o.today);
  const weeks = Array.from({ length: count }, (_, i) => addDays(last, (i - count + 1) * 7));
  const byWeek = new Map<string, DatedSession[]>(weeks.map((w) => [w, []]));
  for (const s of sessions) byWeek.get(weekStart(o.dayOf(s.createdAt)))?.push(s);
  const days = trainingDays(sessions, o.dayOf);

  return weeks.map((week) => {
    const these = byWeek.get(week)!;
    const end = addDays(week, 6);
    const dayCount = [...days].filter((d) => d >= week && d <= end).length;

    // Scoring trainer: points and darts over the week.
    let points = 0, scoringDarts = 0;
    for (const s of these) {
      if (s.modeId !== scoring.id) continue;
      const x = scoringSummary(replay(scoring, s.config as ScoringConfig, s.events as ScoringEvent[]));
      if (x.average === null) continue;
      const darts = x.darts ?? 0;
      points += (x.average / 3) * darts;
      scoringDarts += darts;
    }

    const x = scoringTotals(these, 'x01');
    const x01Darts = 3 * x.length;
    const d = doublesReport(these, o.model);
    const range = mapRange(finishMap(these, o.model), 2, 170);

    let ladder: number | null = null;
    for (const s of these) {
      if (s.modeId !== oneTwentyOne.id) continue;
      for (const a of replay(oneTwentyOne, s.config as OneTwentyOneConfig, s.events as OneTwentyOneEvent[]).history) {
        if (a.checkedOut && (ladder === null || a.target > ladder)) ladder = a.target;
      }
    }

    return {
      week,
      days: dayCount,
      sessions: these.map((s) => s.id),
      scoring: scoringDarts ? { average: scoringDarts >= MIN_TREND_DARTS ? Math.round((points / scoringDarts) * 3 * 10) / 10 : null, darts: scoringDarts } : null,
      x01Scoring: x01Darts ? { average: x01Darts >= MIN_TREND_DARTS ? Math.round((x.reduce((a, b) => a + b, 0) / x.length) * 10) / 10 : null, darts: x01Darts } : null,
      doubles: d.darts ? { rate: d.darts >= MIN_TREND_DARTS ? d.rate : null, darts: d.darts } : null,
      checkout: range.visits
        ? {
            visits: range.visits, checkouts: range.checkouts,
            rate: range.visits >= MIN_TREND_VISITS ? range.checkouts / range.visits : null,
            expected: range.visits >= MIN_TREND_VISITS ? range.expected / range.visits : null,
          }
        : null,
      ladder,
    };
  });
}
