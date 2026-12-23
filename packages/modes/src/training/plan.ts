/**
 * Today's training (phase 11): four short items built from your weak spots, each one tap from playing.
 * Pure: the app generates it once a day and keeps it, so it doesn't change while you work through it.
 */
import { finishPool, type OutRule, type ScoringAim } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, type CheckoutDrillConfig } from '../checkout-drill/checkout-drill';
import { finishWeakness, weakestFinishes, weakestOnlyWeights, type FinishStat } from '../checkout-drill/stats';
import type { DoublesReport } from '../analysis/doubles';
import { aroundTheClock, type AroundTheClockConfig } from './around-the-clock';
import { bobs27, type Bobs27Config } from './bobs-27';
import { oneTwentyOne, type OneTwentyOneConfig } from './one-twenty-one';
import { scoring, type ScoringConfig } from './scoring';

/** A drill config without the player's strategy fields (the app adds them when it starts the item). */
export type PlanDrillConfig = Omit<CheckoutDrillConfig, 'seed' | 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec'>;
export type PlanLadderConfig = Omit<OneTwentyOneConfig, 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec'>;

export type PlanStart =
  | { readonly modeId: 'checkout-drill'; readonly config: PlanDrillConfig }
  | { readonly modeId: 'around-the-clock'; readonly config: AroundTheClockConfig }
  | { readonly modeId: 'bobs-27'; readonly config: Bobs27Config }
  | { readonly modeId: '121'; readonly config: PlanLadderConfig }
  | { readonly modeId: 'scoring'; readonly config: ScoringConfig };

export interface PlanItem {
  readonly id: 'warmup' | 'scoring' | 'doubles' | 'finishing' | 'ladder';
  readonly title: string;
  /** Why this, for you, today. */
  readonly why: string;
  /** How much: "21 targets", "10 finishes". */
  readonly size: string;
  readonly start: PlanStart;
}

export interface TrainingPlan {
  /** Local date it was made for, YYYY-MM-DD. */
  readonly date: string;
  readonly items: readonly PlanItem[];
}

export interface PlanInput {
  readonly doubles: DoublesReport;
  readonly finishes: Record<number, FinishStat>;
  /** Highest checkout of your recent 121 games, oldest first. */
  readonly ladderHighs: readonly number[];
  readonly date: string;
  readonly outRule?: OutRule;
  /** Where to aim for points with your scatter (`bestScoringAims`), and the averages of your recent scoring sessions, oldest first. */
  readonly scoring?: { readonly aims: readonly ScoringAim[]; readonly averages: readonly number[] };
}

const ROUNDS = 10;
/** Times round your weak doubles. */
const DOUBLE_LAPS = 3;
/** How weak a finish must be (`finishWeakness`) for the plan to drill it: quiz answers wrong more than half the time; at the board a clear shortfall. */
const isWeak = (s: FinishStat) => finishWeakness(s) > (s.expected === undefined ? 0.5 : 0.2);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const doubleNumber = (d: string) => (d === 'Bull' ? 25 : Number(d.slice(1)));

const drill = (outRule: OutRule, source: CheckoutDrillConfig['source']): PlanDrillConfig =>
  ({ ...DEFAULT_DRILL_CONFIG, style: 'board', dartsPerVisit: 3, outRule, rounds: ROUNDS, source }) as PlanDrillConfig;

export function trainingPlan(input: PlanInput): TrainingPlan {
  const outRule = input.outRule ?? 'double';
  const items: PlanItem[] = [];

  items.push({
    id: 'warmup', title: 'Warm-up: Around the Clock', size: '21 targets',
    why: 'Find your rhythm before anything counts: 1 to 20 and the bull, any segment.',
    start: { modeId: aroundTheClock.id as 'around-the-clock', config: { ring: 'any', includeBull: true } },
  });

  // Scoring: where your scatter scores most; beat your best recent average.
  const best = input.scoring?.aims[0] ?? null;
  const aim = best?.aim ?? 'T20';
  const recent = (input.scoring?.averages ?? []).slice(-3);
  const t20 = input.scoring?.aims.find((a) => a.aim === 'T20');
  const whyAim = !best ? '' : aim === 'T20'
    ? ` A player with your scatter averages ${best.perVisit.toFixed(1)} per visit there.`
    : ` With your scatter ${aim} scores most: ${best.perVisit.toFixed(1)} per visit${t20 ? `, T20 ${t20.perVisit.toFixed(1)}` : ''}.`;
  items.push({
    id: 'scoring', title: `Scoring: ${aim}`, size: `${ROUNDS} visits`,
    why: (recent.length ? `Beat your best recent average, ${Math.max(...recent).toFixed(1)}.` : 'Most darts in a leg are scoring darts.') + whyAim,
    start: { modeId: scoring.id as 'scoring', config: { aim, rounds: ROUNDS } },
  });

  // Doubles: your two weakest (with enough darts), round and round; else measure them all with Bob's 27.
  const weak = input.doubles.weakest.slice(0, 2);
  if (weak.length) {
    const rows = weak.map((d) => input.doubles.doubles.find((r) => r.double === d)!);
    const targets = Array.from({ length: DOUBLE_LAPS }, () => weak.map(doubleNumber)).flat();
    items.push({
      id: 'doubles', title: `Doubles: ${weak.join(' and ')}`, size: `${targets.length} hits`,
      why: `${rows.map((r) => `${r.double} ${pct(r.rate)} (a player with your scatter: ${pct(r.expected)})`).join(', ')}: your weakest doubles. Hit each in turn, ${DOUBLE_LAPS} times round.`,
      start: { modeId: aroundTheClock.id as 'around-the-clock', config: { ring: 'double', includeBull: false, targets } },
    });
  } else {
    items.push({
      id: 'doubles', title: "Doubles: Bob's 27", size: '21 doubles',
      why: "Three darts at every double: after this the plan knows which ones to work on.",
      start: { modeId: bobs27.id as 'bobs-27', config: bobs27.defaultConfig },
    });
  }

  // Finishing: the finishes you miss most; without history, the everyday range.
  const missed = weakestFinishes(input.finishes, { limit: 8 }).filter(isWeak);
  if (missed.length) {
    const weights = weakestOnlyWeights(input.finishes, finishPool({ min: 2, max: 170 }), 8);
    items.push({
      id: 'finishing', title: 'Finishing: your weakest finishes', size: `${ROUNDS} finishes`,
      why: missed[0]!.expected === undefined
        ? `You miss ${missed.slice(0, 3).map((s) => s.score).join(', ')} most often. At the board, with the plan after every dart.`
        : `You check out ${missed.slice(0, 3).map((s) => s.score).join(', ')} less often than a player with your scatter, in games and drills.`,
      start: { modeId: 'checkout-drill', config: drill(outRule, { kind: 'weighted', min: 2, max: 170, excludeBogeys: true, weights }) },
    });
  } else {
    items.push({
      id: 'finishing', title: 'Finishing: 41 to 80', size: `${ROUNDS} finishes`,
      why: 'Two- and three-dart finishes, the ones every leg comes down to. Your weakest ones get their own drill once you have played some.',
      start: { modeId: 'checkout-drill', config: drill(outRule, { kind: 'random', min: 41, max: 80, excludeBogeys: true }) },
    });
  }

  // Ladder: start just below your recent best so the climb is a stretch, not a grind.
  const highs = input.ladderHighs.slice(-3);
  const high = highs.length ? Math.max(...highs) : null;
  const start = high === null ? 101 : Math.max(61, Math.min(160, high - 10));
  items.push({
    id: 'ladder', title: `121 ladder from ${start}`, size: `${ROUNDS} targets`,
    why: high === null
      ? 'Finish in 9 darts and the target goes up by one: how high can you climb?'
      : `Your recent best is ${high}: start a little below and push past it.`,
    start: { modeId: oneTwentyOne.id as '121', config: { start, visits: 3, onMiss: 'safe', rounds: ROUNDS, outRule } },
  });

  return { date: input.date, items };
}
