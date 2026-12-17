/**
 * Today's training (phase 11): four short items built from your weak spots, each one tap from playing.
 * Pure: the app generates it once a day and keeps it, so it doesn't change while you work through it.
 */
import { finishPool, type OutRule } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, type CheckoutDrillConfig } from '../checkout-drill/checkout-drill';
import { smoothedRate, weakestFinishes, weakestOnlyWeights, type FinishStat } from '../checkout-drill/stats';
import type { DoublesReport } from '../analysis/doubles';
import { aroundTheClock, type AroundTheClockConfig } from './around-the-clock';
import { bobs27, type Bobs27Config } from './bobs-27';
import { oneTwentyOne, type OneTwentyOneConfig } from './one-twenty-one';

/** A drill config without the player's strategy fields (the app adds them when it starts the item). */
export type PlanDrillConfig = Omit<CheckoutDrillConfig, 'seed' | 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec'>;
export type PlanLadderConfig = Omit<OneTwentyOneConfig, 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec'>;

export type PlanStart =
  | { readonly modeId: 'checkout-drill'; readonly config: PlanDrillConfig }
  | { readonly modeId: 'around-the-clock'; readonly config: AroundTheClockConfig }
  | { readonly modeId: 'bobs-27'; readonly config: Bobs27Config }
  | { readonly modeId: '121'; readonly config: PlanLadderConfig };

export interface PlanItem {
  readonly id: 'warmup' | 'doubles' | 'finishing' | 'ladder';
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
}

const ROUNDS = 10;
/** Times round your weak doubles. */
const DOUBLE_LAPS = 3;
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
  const missed = weakestFinishes(input.finishes, { limit: 8 }).filter((s) => smoothedRate(s) < 0.5);
  if (missed.length) {
    const weights = weakestOnlyWeights(input.finishes, finishPool({ min: 2, max: 170 }), 8);
    items.push({
      id: 'finishing', title: 'Finishing: your weakest finishes', size: `${ROUNDS} finishes`,
      why: `You miss ${missed.slice(0, 3).map((s) => s.score).join(', ')} most often. At the board, with the plan after every dart.`,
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
  const recent = input.ladderHighs.slice(-3);
  const best = recent.length ? Math.max(...recent) : null;
  const start = best === null ? 101 : Math.max(61, Math.min(160, best - 10));
  items.push({
    id: 'ladder', title: `121 ladder from ${start}`, size: `${ROUNDS} targets`,
    why: best === null
      ? 'Finish in 9 darts and the target goes up by one: how high can you climb?'
      : `Your recent best is ${best}: start a little below and push past it.`,
    start: { modeId: oneTwentyOne.id as '121', config: { start, visits: 3, onMiss: 'safe', rounds: ROUNDS, outRule } },
  });

  return { date: input.date, items };
}
