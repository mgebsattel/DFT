/**
 * Statistics across checkout-drill sessions, derived purely from their event logs.
 * Nothing is stored twice: replaying the sessions is the single source of truth.
 */
import { replay } from '../game-mode';
import { checkoutDrill, roundCredit, visitsPerFinish, type CheckoutDrillConfig, type DrillEvent, type RoundRecord } from './checkout-drill';

export interface DrillSessionData {
  readonly config: CheckoutDrillConfig;
  readonly events: readonly DrillEvent[];
}

interface Tally { attempts: number; successes: number }

export interface FinishStat {
  readonly score: number;
  readonly attempts: number;
  /** Checkouts plus quiz credit: a nearly-best route counts most of a success, so this can be fractional. */
  readonly successes: number;
  /** successes / attempts */
  readonly rate: number;
  /** Checkout rate your scatter predicts for these attempts (finishes at the board, phase 36); absent for quiz answers. */
  readonly expected?: number;
  readonly quiz: Tally;
  readonly board: Tally;
}


/** Every round played in these sessions (skipped rounds left out), with the session's config. */
/**
 * Played rounds of one-visit finishes. 6- and 9-dart sessions (several visits per finish) measure something else
 * and are left out of per-finish stats, weakest finishes and habits.
 */
export function playedRounds(sessions: readonly DrillSessionData[]): { config: CheckoutDrillConfig; round: RoundRecord }[] {
  // Simulated sessions (phase 20) are your scatter's darts, not yours: left out.
  return sessions.filter((s) => visitsPerFinish(s.config) === 1 && s.config.style !== 'sim').flatMap((s) =>
    replay(checkoutDrill, s.config, s.events)
      .history.filter((r) => r.outcome !== 'skipped')
      .map((round) => ({ config: s.config, round })),
  );
}

/**
 * Success per finish across all sessions, keyed by score. Scores never played are absent.
 * `style` keeps only darts thrown at the board or only quiz answers: knowing a route isn't checking it out, so
 * the stats screen, the training plan and board drills look at one kind at a time.
 */
export function finishStats(sessions: readonly DrillSessionData[], o: { readonly style?: 'board' | 'quiz' } = {}): Record<number, FinishStat> {
  const acc: Record<number, { quiz: Tally; board: Tally }> = {};
  for (const { config, round } of playedRounds(sessions)) {
    if (o.style && (config.style === 'quiz') !== (o.style === 'quiz')) continue;
    const e = (acc[round.score] ??= { quiz: { attempts: 0, successes: 0 }, board: { attempts: 0, successes: 0 } });
    const t = config.style === 'quiz' ? e.quiz : e.board;
    t.attempts++;
    t.successes += roundCredit(round);
  }
  const out: Record<number, FinishStat> = {};
  for (const [k, v] of Object.entries(acc)) {
    const attempts = v.quiz.attempts + v.board.attempts;
    const successes = v.quiz.successes + v.board.successes;
    out[Number(k)] = { score: Number(k), attempts, successes, rate: successes / attempts, quiz: v.quiz, board: v.board };
  }
  return out;
}

/**
 * Success rate pulled toward 50% while there is little data (Laplace smoothing), so one
 * lucky or unlucky attempt doesn't dominate.
 */
export const smoothedRate = (s: Pick<FinishStat, 'attempts' | 'successes'> | undefined): number =>
  s ? (s.successes + 1) / (s.attempts + 2) : 0.5;

/**
 * How weak a finish is, 0 to 1. Quiz answers: how often you get it wrong. At the board: the share of the checkouts your
 * scatter predicts that you are missing, pulled toward 0 with one checkout, so a finish hardly anyone makes is never
 * weak and two misses are not yet a verdict.
 */
export function finishWeakness(s: Pick<FinishStat, 'attempts' | 'successes' | 'expected'> | undefined): number {
  if (s?.expected === undefined) return 1 - smoothedRate(s);
  const due = s.attempts * s.expected;
  return Math.max(0, (due - s.successes) / (due + 1));
}

/** Played finishes in a range, weakest first; at the board only those below what your scatter predicts. */
export function weakestFinishes(stats: Record<number, FinishStat>, o: { min?: number; max?: number; limit?: number } = {}): FinishStat[] {
  return Object.values(stats)
    .filter((s) => s.score >= (o.min ?? 2) && s.score <= (o.max ?? 170) && (s.expected === undefined || finishWeakness(s) > 0))
    .sort((a, b) => finishWeakness(b) - finishWeakness(a) || b.attempts - a.attempts || a.score - b.score)
    .slice(0, o.limit ?? Infinity);
}

/**
 * Selection weights for a weakest-first drill.
 * - Played finishes: grows with the square of the weakness, so a finish you always miss
 *   (0/3 → 6.9) comes up ~10× as often as one you always get right (3/3 → 0.6).
 * - Unplayed finishes: a small exploration weight, so a few weak finishes aren't drowned out
 *   by 150 finishes you've never seen, but new ones still come up now and then. With no stats
 *   at all every finish gets the same weight, i.e. a plain random drill.
 */
export const UNPLAYED_WEIGHT = 0.1;

export function weaknessWeights(stats: Record<number, FinishStat>, pool: readonly number[]): Record<number, number> {
  const out: Record<number, number> = {};
  for (const n of pool) {
    const s = stats[n];
    const weakness = finishWeakness(s);
    out[n] = s ? Math.round((0.2 + 10 * weakness ** 2) * 100) / 100 : UNPLAYED_WEIGHT;
  }
  return out;
}

/** Weights for drilling only the `limit` weakest played finishes (others never come up). */
export function weakestOnlyWeights(stats: Record<number, FinishStat>, pool: readonly number[], limit = 8): Record<number, number> {
  const weak = new Set(weakestFinishes(stats, { limit }).map((s) => s.score));
  const all = weaknessWeights(stats, pool);
  return Object.fromEntries(pool.map((n) => [n, weak.has(n) ? all[n]! : 0]));
}

export type DeviationKind = 'finishing-double' | 'extra-dart' | 'setup' | 'no-checkout';

export interface Deviation {
  readonly key: string;
  readonly kind: DeviationKind;
  readonly text: string;
  readonly count: number;
  /** Finishes where it happened (most recent last). */
  readonly scores: readonly number[];
}

/**
 * Patterns in how quiz answers differ from the recommendation, most frequent first.
 * (Board rounds record where darts landed, not where they were aimed, so they can't show habits.)
 */
export function deviations(sessions: readonly DrillSessionData[]): Deviation[] {
  const groups = new Map<string, { kind: DeviationKind; text: string; scores: number[] }>();
  const add = (key: string, kind: DeviationKind, text: string, score: number) => {
    const g = groups.get(key) ?? { kind, text, scores: [] };
    g.scores.push(score);
    groups.set(key, g);
  };
  for (const { config, round } of playedRounds(sessions)) {
    if (config.style !== 'quiz' || !round.answer || !round.recommended) continue;
    const yours = round.answer, rec = round.recommended;
    if (round.outcome === 'illegal') {
      add('no-checkout', 'no-checkout', 'Routes that don\'t check out', round.score);
    } else if (round.outcome === 'legal') {
      if (yours.length > rec.length) {
        add('extra-dart', 'extra-dart', `You use ${yours.length} darts where ${rec.length} are enough`, round.score);
      } else if (yours.at(-1) !== rec.at(-1)) {
        add(`double:${yours.at(-1)}>${rec.at(-1)}`, 'finishing-double', `You finish on ${yours.at(-1)} where ${rec.at(-1)} is recommended`, round.score);
      } else {
        add('setup', 'setup', 'Same double, different set-up dart', round.score);
      }
    }
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, kind: g.kind, text: g.text, count: g.scores.length, scores: g.scores }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}
