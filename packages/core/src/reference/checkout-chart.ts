import { parseSegments, scoreOf } from '../board/segment';
import type { Route } from '../solver/enumerate';

/**
 * Reference checkout chart (double out, 3 darts in hand): the routes commonly printed on
 * checkout charts and used by club and pro players, with the usual alternatives.
 *
 * Purpose: a yardstick for the route engine (how often does it agree with established
 * practice?) and, later, a "chart mode" in the app. It is NOT the source of truth for
 * recommendations: the engine derives those itself and must explain any disagreement.
 *
 * Scores up to 40 follow a rule instead of a list (see `acceptedChartRoutes`).
 */
export const REFERENCE_CHART: Readonly<Record<number, readonly string[]>> = Object.freeze({
  41: ['S9 D16', 'S1 D20'],
  42: ['S10 D16', 'S2 D20'],
  43: ['S11 D16', 'S3 D20'],
  44: ['S12 D16', 'S4 D20'],
  45: ['S13 D16', 'S5 D20'],
  46: ['S14 D16', 'S6 D20'],
  47: ['S15 D16', 'S7 D20'],
  48: ['S16 D16', 'S8 D20'],
  49: ['S17 D16', 'S9 D20'],
  50: ['S18 D16', 'S10 D20', 'Bull'],
  51: ['S19 D16', 'S11 D20'],
  52: ['S20 D16', 'S12 D20'],
  53: ['S13 D20'],
  54: ['S14 D20'],
  55: ['S15 D20'],
  56: ['S16 D20', 'T8 D16'],
  57: ['S17 D20', '25 D16'],
  58: ['S18 D20'],
  59: ['S19 D20'],
  60: ['S20 D20'],
  61: ['T15 D8', '25 D18', 'T11 D14'],
  62: ['T10 D16', 'T14 D10'],
  63: ['T13 D12', 'T17 D6'],
  64: ['T16 D8', 'T14 D11'],
  65: ['T19 D4', '25 D20', 'T15 D10'],
  66: ['T10 D18', 'T14 D12', 'T16 D9'],
  67: ['T17 D8', 'T9 D20'],
  68: ['T20 D4', 'T16 D10', 'T18 D7'],
  69: ['T19 D6', 'T15 D12'],
  70: ['T18 D8', 'T10 D20', 'T20 D5'],
  71: ['T13 D16', 'T17 D10'],
  72: ['T16 D12', 'T12 D18'],
  73: ['T19 D8', 'T11 D20'],
  74: ['T14 D16', 'T16 D13'],
  75: ['T17 D12', 'T15 D15', '25 Bull'],
  76: ['T20 D8', 'T16 D14'],
  77: ['T19 D10', 'T15 D16'],
  78: ['T18 D12', 'T14 D18'],
  79: ['T19 D11', 'T13 D20'],
  80: ['T20 D10', 'T16 D16'],
  81: ['T19 D12', 'T15 D18'],
  82: ['Bull D16', 'T14 D20'],
  83: ['T17 D16'],
  84: ['T20 D12', 'T16 D18'],
  85: ['T15 D20', 'T19 D14'],
  86: ['T18 D16'],
  87: ['T17 D18'],
  88: ['T20 D14', 'T16 D20'],
  89: ['T19 D16'],
  90: ['T20 D15', 'T18 D18', 'Bull D20'],
  91: ['T17 D20'],
  92: ['T20 D16'],
  93: ['T19 D18'],
  94: ['T18 D20'],
  95: ['T19 D19'],
  96: ['T20 D18'],
  97: ['T19 D20'],
  98: ['T20 D19'],
  99: ['T19 S10 D16', 'T20 S7 D16'],
  100: ['T20 D20'],
  101: ['T17 Bull', 'T20 S9 D16', 'T20 S1 D20'],
  102: ['T20 S10 D16', 'T19 S13 D16'],
  103: ['T19 S14 D16', 'T20 S3 D20'],
  104: ['T18 Bull', 'T19 S15 D16', 'T20 S12 D16'],
  105: ['T20 S13 D16', 'T19 S16 D16'],
  106: ['T20 S14 D16', 'T20 T10 D8'],
  107: ['T19 Bull', 'T20 S15 D16'],
  108: ['T20 S16 D16', 'T19 S19 D16'],
  109: ['T20 S17 D16', 'T19 S20 D16'],
  110: ['T20 Bull', 'T20 S18 D16'],
  111: ['T20 S19 D16', 'T19 S14 D20'],
  112: ['T20 S20 D16', 'T20 T12 D8'],
  113: ['T20 S13 D20', 'T19 S16 D20'],
  114: ['T20 S14 D20', 'T19 S17 D20'],
  115: ['T20 S15 D20', 'T19 S18 D20'],
  116: ['T20 S16 D20', 'T19 S19 D20'],
  117: ['T20 S17 D20', 'T19 S20 D20'],
  118: ['T20 S18 D20'],
  119: ['T19 T12 D13', 'T19 T10 D16', 'T20 T13 D10'],
  120: ['T20 S20 D20'],
  121: ['T20 T11 D14', 'T17 T10 D20', '25 T20 D18'],
  122: ['T18 T20 D4', 'T20 T14 D10', '25 T19 D20'],
  123: ['T19 T16 D9', 'T20 T13 D12'],
  124: ['T20 T16 D8', 'T20 T14 D11'],
  125: ['25 T20 D20', 'T20 T15 D10'],
  126: ['T19 T19 D6', 'T20 T16 D9'],
  127: ['T20 T17 D8'],
  128: ['T18 T14 D16', 'T20 T20 D4', 'T18 T18 D10'],
  129: ['T19 T16 D12', 'T20 T19 D6'],
  130: ['T20 T20 D5', 'T20 T18 D8'],
  131: ['T20 T13 D16', 'T19 T14 D16'],
  132: ['Bull Bull D16', 'T20 T16 D12'],
  133: ['T20 T19 D8', 'T20 T17 D11'],
  134: ['T20 T14 D16'],
  135: ['Bull T15 D20', 'T20 T17 D12', '25 T20 Bull'],
  136: ['T20 T20 D8'],
  137: ['T20 T19 D10', 'T19 T16 D16'],
  138: ['T20 T18 D12'],
  139: ['T19 T14 D20', 'T20 T13 D20'],
  140: ['T20 T20 D10'],
  141: ['T20 T19 D12', 'T20 T15 D18'],
  142: ['T20 T14 D20'],
  143: ['T20 T17 D16', 'T19 T18 D16'],
  144: ['T20 T20 D12'],
  145: ['T20 T15 D20'],
  146: ['T20 T18 D16', 'T19 T19 D16'],
  147: ['T20 T17 D18', 'T19 T18 D18'],
  148: ['T20 T16 D20'],
  149: ['T20 T19 D16'],
  150: ['T20 T18 D18', 'T20 T20 D15'],
  151: ['T20 T17 D20'],
  152: ['T20 T20 D16'],
  153: ['T20 T19 D18'],
  154: ['T20 T18 D20'],
  155: ['T20 T19 D19'],
  156: ['T20 T20 D18'],
  157: ['T20 T19 D20'],
  158: ['T20 T20 D19'],
  160: ['T20 T20 D20'],
  161: ['T20 T17 Bull'],
  164: ['T20 T18 Bull', 'T19 T19 Bull'],
  167: ['T20 T19 Bull'],
  170: ['T20 T20 Bull'],
});

/** Doubles a chart aims to leave for odd scores up to 40. */
const ODD_LEAVE_DOUBLES = [16, 8, 20, 4, 2, 1];

/** Routes the chart accepts for `score` (3 darts, double out). Empty if the chart has no entry. */
export function acceptedChartRoutes(score: number): Route[] {
  if (score >= 2 && score <= 40) {
    if (score % 2 === 0) return [parseSegments(`D${score / 2}`)!];
    return ODD_LEAVE_DOUBLES.filter((d) => score - 2 * d >= 1 && score - 2 * d <= 20).map((d) => parseSegments(`S${score - 2 * d} D${d}`)!);
  }
  return (REFERENCE_CHART[score] ?? []).map((s) => {
    const r = parseSegments(s);
    if (!r) throw new Error(`Bad chart entry for ${score}: ${s}`);
    return r;
  });
}

export const chartScores = (): number[] =>
  Array.from({ length: 169 }, (_, i) => i + 2).filter((n) => acceptedChartRoutes(n).length > 0);

/** Sum of a route, for chart validation. */
export const routeTotal = (r: Route): number => r.reduce((s, t) => s + scoreOf(t), 0);
