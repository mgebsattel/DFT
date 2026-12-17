export type EvaluatorId =
  | 'fewest-darts'
  | 'double-quality'
  | 'miss-tolerance'
  | 'target-size'
  | 'board-flow'
  | 'preference';

/**
 * How a player weighs the criteria. The same engine reproduces "chart" checkouts
 * with the standard profile and adapts to a player with a custom one.
 */
export interface StrategyProfile {
  readonly id: string;
  readonly name: string;
  readonly weights: Readonly<Record<EvaluatorId, number>>;
  /** Doubles the player likes to finish on, e.g. [16, 20]. 25 = bull. */
  readonly favouriteDoubles: readonly number[];
}

/**
 * Standard weights, tuned against the reference checkout chart and the ranking invariants
 * (sweep over 1 600 weight sets, 2026-12-16; neighbouring values score within 1–3 routes).
 */
export const STANDARD_PROFILE: StrategyProfile = Object.freeze({
  id: 'standard',
  name: 'Standard',
  weights: Object.freeze({
    'fewest-darts': 5,
    'double-quality': 1.5,
    'miss-tolerance': 2,
    'target-size': 4,
    'board-flow': 0, // measured: adds nothing once miss tolerance and target size are in
    preference: 1.5,
  }),
  favouriteDoubles: Object.freeze([]),
});

export function customProfile(
  overrides: { name?: string; weights?: Partial<Record<EvaluatorId, number>>; favouriteDoubles?: readonly number[] },
  base: StrategyProfile = STANDARD_PROFILE,
): StrategyProfile {
  return Object.freeze({
    id: 'custom',
    name: overrides.name ?? 'Custom',
    weights: Object.freeze({ ...base.weights, ...overrides.weights }),
    favouriteDoubles: Object.freeze([...(overrides.favouriteDoubles ?? base.favouriteDoubles)]),
  });
}
