/** What a strategy changes (phase 32): agreement with the reference chart, and the routes that differ from Standard. */
import { label } from '../board/segment';
import { throwModelFor, type ThrowSpec } from '../probability/throw-model';
import { chartAgreement } from '../reference/chart-agreement';
import { formatRoute } from '../solver/enumerate';
import type { StrategyProfile } from './profile';
import { bestRoute, type StrategyOptions } from './ranker';

/** Plain data, so it can go to a worker and back. */
export interface StrategyPreviewInput {
  readonly profile: StrategyProfile;
  /** "My skill": the scatter the advice uses (its shape and aim bias too), with your measured doubles. Absent = Standard engine. */
  readonly skill?: { readonly throwSigma: number; readonly throwSpec?: ThrowSpec | null; readonly doubleRatios?: Readonly<Record<number, number>> | null };
}

export interface StrategyPreview {
  /** Share of chart finishes this strategy agrees with (0–1), and the same for Standard. */
  readonly agreement: number;
  readonly standard: number;
  /** Finishes whose route differs from Standard, with the first ten. */
  readonly changed: number;
  readonly diffs: readonly { readonly score: number; readonly mine: readonly string[]; readonly std: readonly string[] }[];
}

const SHOWN = 10;

export function strategyPreview({ profile, skill }: StrategyPreviewInput): StrategyPreview {
  const model = skill && throwModelFor(skill);
  const o: StrategyOptions = { profile, ...(model ? { throwModel: model } : {}) };
  const diffs: StrategyPreview['diffs'][number][] = [];
  let changed = 0;
  for (let score = 2; score <= 170; score++) {
    const mine = bestRoute(score, 3, o);
    const std = bestRoute(score, 3);
    if (!mine || !std || formatRoute(mine) === formatRoute(std)) continue;
    changed++;
    if (diffs.length < SHOWN) diffs.push({ score, mine: mine.map(label), std: std.map(label) });
  }
  return { agreement: chartAgreement(o).rate, standard: chartAgreement().rate, changed, diffs };
}
