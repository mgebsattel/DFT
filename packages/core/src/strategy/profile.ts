export type EvaluatorId =
  | 'fewest-darts'
  | 'double-quality'
  | 'miss-tolerance'
  | 'target-size'
  | 'board-flow'
  | 'preference'
  | 'your-doubles';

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
  /**
   * Your measured doubles (phase 15): hit rate ÷ what your scatter predicts, per double (1–20, 25 = bull), e.g.
   * { 16: 1.3, 20: 0.7 }. Missing = as predicted. Absent or empty = routes as before.
   */
  readonly doubleRatios?: Readonly<Record<number, number>>;
}

/** Weight of the "your doubles" criterion once you have measured doubles (0 without: routes stay exactly the same). */
export const YOUR_DOUBLES_WEIGHT = 1;
export const hasRatios = (p: StrategyProfile) => !!p.doubleRatios && Object.keys(p.doubleRatios).length > 0;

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
    'your-doubles': 0, // only with measured doubles (customProfile sets YOUR_DOUBLES_WEIGHT)
  }),
  favouriteDoubles: Object.freeze([]),
});

export function customProfile(
  overrides: { name?: string; weights?: Partial<Record<EvaluatorId, number>>; favouriteDoubles?: readonly number[]; doubleRatios?: Readonly<Record<number, number>> | null },
  base: StrategyProfile = STANDARD_PROFILE,
): StrategyProfile {
  const ratios = overrides.doubleRatios && Object.keys(overrides.doubleRatios).length ? overrides.doubleRatios : null;
  return Object.freeze({
    id: 'custom',
    name: overrides.name ?? 'Custom',
    weights: Object.freeze({ ...base.weights, ...(ratios ? { 'your-doubles': YOUR_DOUBLES_WEIGHT } : {}), ...overrides.weights }),
    favouriteDoubles: Object.freeze([...(overrides.favouriteDoubles ?? base.favouriteDoubles)]),
    ...(ratios ? { doubleRatios: Object.freeze(Object.fromEntries(Object.entries(ratios).sort(([a], [b]) => Number(a) - Number(b)))) } : {}),
  });
}
