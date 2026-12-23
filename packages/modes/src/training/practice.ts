/**
 * Ready-made practice (phase 37): what an analysis page, an Insights suggestion or a finished game offers to train next.
 * Pure descriptions; the app starts them all in one place (`startPractice`), adding your strategy, a seed and, where
 * no out rule is given, the one from your settings.
 */
import { canFinish, finishPool, finishableWithin, parseSegment, type OutRule } from '@dft/core';
import type { StoredSession } from '../calibration';
import { BEST_AIM, checkoutDrill, type CheckoutDrillConfig, type DrillEvent } from '../checkout-drill/checkout-drill';
import { replay } from '../game-mode';
import { setupDrill, setupPool, type SetupDrillConfig, type SetupEvent } from '../setup-drill/setup-drill';
import { yourVisits } from '../analysis/your-visits';
import { aroundTheClock, type AroundTheClockConfig, type AroundTheClockEvent } from './around-the-clock';
import { bobs27, bobsAim, type Bobs27Config, type Bobs27Event } from './bobs-27';
import { finishDuel, type FinishDuelConfig, type FinishDuelEvent } from './finish-duel';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneEvent } from './one-twenty-one';
import { SCORING_AIMS, type ScoringConfig } from './scoring';

type Rule = { readonly outRule?: OutRule };

export type PracticeStart =
  | { readonly modeId: 'checkout-drill'; readonly config: Pick<CheckoutDrillConfig, 'source' | 'style' | 'dartsPerVisit' | 'visits' | 'rounds'> & Rule }
  | { readonly modeId: 'setup-drill'; readonly config: Pick<SetupDrillConfig, 'min' | 'max' | 'includeBogeys' | 'scores' | 'style' | 'rounds'> & Rule }
  | { readonly modeId: '121'; readonly config: Pick<OneTwentyOneConfig, 'start' | 'visits' | 'onMiss' | 'rounds'> & Rule }
  /** Against the computer at your own level. */
  | { readonly modeId: 'finish-duel'; readonly config: Pick<FinishDuelConfig, 'min' | 'max' | 'target'> & Rule }
  | { readonly modeId: 'around-the-clock'; readonly config: AroundTheClockConfig }
  | { readonly modeId: 'bobs-27'; readonly config: Bobs27Config }
  | { readonly modeId: 'scoring'; readonly config: ScoringConfig };

export interface Practice {
  /** "Practise 81", "Practise D10 and D5". */
  readonly title: string;
  /** How much: "10 finishes at the board". */
  readonly size: string;
  readonly start: PracticeStart;
}

const unique = <T>(xs: readonly T[]) => [...new Set(xs)];
/** "81", "81 and 40", "81, 40 and 32"; more than three as a count of `what`. */
function names(xs: readonly (string | number)[], what: string): string {
  if (xs.length > 3) return `${xs.length} ${what}`;
  return xs.length < 2 ? String(xs[0]) : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
}

export interface FinishPracticeOptions {
  readonly style?: CheckoutDrillConfig['style'];
  /** The out rule to play; absent = the one in the settings (finishes are then checked for double out). */
  readonly outRule?: OutRule;
  readonly darts?: 1 | 2 | 3;
  readonly visits?: 1 | 2 | 3;
  /** How often each finish comes up against the others; absent = all alike. */
  readonly weights?: Readonly<Record<number, number>>;
}

const STYLE = { board: 'at the board', quiz: 'as a quiz', sim: 'simulated' } as const;

/** A checkout drill on exactly these finishes; null when none of them can be finished with these darts. */
export function practiseFinishes(scores: readonly number[], o: FinishPracticeOptions = {}): Practice | null {
  const { style = 'board', darts = 3, visits = 1, outRule } = o;
  const rule = outRule ?? 'double';
  const list = unique(scores).filter((n) => (visits > 1 ? finishableWithin(n, visits, rule) : canFinish(n, darts, rule)));
  if (!list.length) return null;
  const min = Math.min(...list), max = Math.max(...list);
  // A finish without a weight counts as 1, so every score between needs a 0, under any out rule: the app may start
  // this with master out, where 159, 162 … are finishes too.
  const weights = Object.fromEntries(Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => [n, list.includes(n) ? o.weights?.[n] ?? 1 : 0]));
  const rounds = list.length === 1 ? 10 : Math.max(6, Math.min(10, 2 * list.length));
  return {
    title: `Practise ${names(list, 'finishes')}`,
    size: `${rounds} finishes ${STYLE[style]}`,
    start: {
      modeId: 'checkout-drill',
      config: {
        source: list.length === 1 ? { kind: 'fixed', score: list[0]! } : { kind: 'weighted', min, max, excludeBogeys: true, chosen: true, weights },
        style, dartsPerVisit: darts, rounds, ...(visits > 1 ? { visits } : {}), ...(outRule ? { outRule } : {}),
      },
    },
  };
}

/**
 * Darts at exactly these targets ("D10", "Bull", "T19", "S16"): a treble people score with goes to the scoring trainer,
 * everything else is hit in turn with Around the Clock. Targets of another ring than the first are left out.
 */
export function practiseTargets(aims: readonly string[]): Practice | null {
  const list = unique(aims).map((a) => ({ a, seg: parseSegment(a) })).filter((x) => x.seg && x.seg.ring !== 'MISS');
  const first = list[0]?.seg;
  if (!first) return null;
  if (list.length === 1 && first.ring === 'T' && (SCORING_AIMS as readonly string[]).includes(list[0]!.a)) return { ...practiseScoring(list[0]!.a), title: `Practise ${list[0]!.a}` };
  const ringOf = (r: string) => (r === 'D' || r === 'DB' ? 'double' : r === 'T' ? 'treble' : 'any');
  const ring = ringOf(first.ring);
  const same = list.filter((x) => ringOf(x.seg!.ring) === ring);
  const laps = same.length === 1 && ring !== 'treble' ? 5 : 3;
  const targets = Array.from({ length: laps }, () => same.map((x) => x.seg!.number ?? 25)).flat();
  return {
    title: `Practise ${names(same.map((x) => x.a), 'targets')}`,
    size: `${targets.length} hits`,
    start: { modeId: 'around-the-clock', config: { ring, includeBull: false, targets } },
  };
}

export function practiseScoring(aim: string): Practice {
  return { title: `Practise scoring at ${aim}`, size: '10 visits', start: { modeId: 'scoring', config: { aim, rounds: 10 } } };
}

/** Setting up a finish from exactly these scores, or from the usual ones (171 to 300 and the bogey numbers). */
export function practiseSetups(scores?: readonly number[], o: { readonly style?: SetupDrillConfig['style']; readonly outRule?: OutRule } = {}): Practice | null {
  const { style = 'board', outRule } = o;
  const rule = outRule ? { outRule } : {};
  if (!scores) return { title: 'Practise set-ups', size: '10 set-ups', start: { modeId: 'setup-drill', config: { min: 171, max: 300, includeBogeys: true, style, rounds: 10, ...rule } } };
  const pool = setupPool({ min: 2, max: 501, includeBogeys: false, outRule: outRule ?? 'double', scores });
  if (!pool.length) return null;
  const rounds = pool.length === 1 ? 5 : Math.max(6, Math.min(10, 2 * pool.length));
  return {
    title: `Practise setting up from ${names(pool, 'scores')}`,
    size: `${rounds} set-ups`,
    start: { modeId: 'setup-drill', config: { min: pool[0]!, max: pool.at(-1)!, includeBogeys: false, scores: pool, style, rounds, ...rule } },
  };
}

/** A finish duel against the computer at your level; null when the range has no finish. */
export function practiseDuel(min: number, max: number, outRule?: OutRule): Practice | null {
  if (!finishPool({ min, max, outRule: outRule ?? 'double' }).length) return null;
  return {
    title: `Duel on ${min === max ? min : `${min} to ${max}`}`, size: 'first to 3',
    start: { modeId: 'finish-duel', config: { min, max, target: 3, ...(outRule ? { outRule } : {}) } },
  };
}

export const WARM_UP: Practice = Object.freeze({
  title: 'Warm up', size: '21 targets', start: { modeId: 'around-the-clock', config: { ring: 'any', includeBull: true } },
}) as Practice;

/** In a game, missing a finish above this in one visit is normal and nothing to drill. */
const EVERYDAY = 100;
/** Most often first. */
const byCount = (xs: readonly number[]) => unique(xs).sort((a, b) => xs.filter((x) => x === b).length - xs.filter((x) => x === a).length);

/** What a finished session shows you should practise next; null when nothing was missed (or there is nothing to aim at). */
export function nextPractice(s: StoredSession): Practice | null {
  if (s.modeId === checkoutDrill.id) {
    const cfg = s.config as CheckoutDrillConfig;
    if (cfg.source.kind === 'fixed') return null; // "Train again" is the same drill
    const missed = replay(checkoutDrill, cfg, s.events as DrillEvent[]).history.filter((r) => (cfg.style === 'sim'
      ? r.decisions?.some((d) => d.credit < BEST_AIM)
      : r.outcome !== 'correct' && r.outcome !== 'checked-out'));
    return practiseFinishes(byCount(missed.map((r) => r.score)), { style: cfg.style, darts: cfg.dartsPerVisit, visits: cfg.visits ?? 1, outRule: cfg.outRule });
  }
  if (s.modeId === setupDrill.id) {
    const cfg = s.config as SetupDrillConfig;
    const missed = replay(setupDrill, cfg, s.events as SetupEvent[]).history.filter((r) => !['correct', 'set-up', 'checked-out', 'skipped'].includes(r.outcome));
    return missed.length ? practiseSetups(byCount(missed.map((r) => r.start)), { style: cfg.style, outRule: cfg.outRule }) : null;
  }
  if (s.modeId === oneTwentyOne.id) {
    const cfg = s.config as OneTwentyOneConfig;
    const missed = replay(oneTwentyOne, cfg, s.events as OneTwentyOneEvent[]).history.filter((a) => !a.checkedOut);
    return practiseFinishes(byCount(missed.map((a) => a.target)), { visits: Math.min(3, Math.max(1, cfg.visits)) as 1 | 2 | 3, outRule: cfg.outRule });
  }
  if (s.modeId === finishDuel.id) {
    const cfg = s.config as FinishDuelConfig;
    const lost = replay(finishDuel, cfg, s.events as FinishDuelEvent[]).history.filter((r) => r.winner === 1);
    return practiseFinishes(byCount(lost.map((r) => r.finish)), { outRule: cfg.outRule });
  }
  if (s.modeId === 'x01') {
    const missed = yourVisits(s).filter((v) => !v.checkedOut && v.start! <= EVERYDAY);
    return practiseFinishes(byCount(missed.map((v) => v.start!)), missed[0] ? { outRule: missed[0].rule! } : {});
  }
  if (s.modeId === aroundTheClock.id) {
    const cfg = s.config as AroundTheClockConfig;
    const slow = replay(aroundTheClock, cfg, s.events as AroundTheClockEvent[]).perTarget
      .filter((t) => t.darts > 3).sort((a, b) => b.darts - a.darts).slice(0, 3);
    const letter = { any: 'S', double: 'D', treble: 'T' }[cfg.ring];
    return practiseTargets(slow.map((t) => (t.target === 25 ? (cfg.ring === 'double' ? 'Bull' : '25') : `${letter}${t.target}`)));
  }
  if (s.modeId === bobs27.id) {
    const missed = replay(bobs27, s.config as Bobs27Config, s.events as Bobs27Event[]).rounds.filter((r) => r.hits === 0);
    return practiseTargets(missed.slice(0, 4).map((r) => bobsAim(r.target)));
  }
  return null;
}
