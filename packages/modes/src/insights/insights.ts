/**
 * Insights (phase 7): what a player's logged darts say about their game, beyond averages. Everything is derived
 * from the stored sessions by replaying them, and judged against the player's own scatter (the throw model), so
 * "good" means better than someone with your accuracy would do, not better than a pro.
 */
import { doublesReport } from '../analysis/doubles';
import {
  SKILL_LEVELS, adviseLeg, bestScoringAims, canFinish, fitScatter, label, legSolver, minDartsToFinish, parseSegment, throwModelFor,
  type OutRule, type Segment, type ThrowSpec,
} from '@dft/core';
import { landingsOf, type Landing } from '../analysis/throws';
import { boardFinishStats, yourVisits } from '../analysis/your-visits';
import { WARM_UP, practiseDuel, practiseFinishes, practiseScoring, practiseSetups, practiseTargets, type Practice } from '../training/practice';
import { weakestFinishes, weaknessWeights } from '../checkout-drill/stats';
import { summariseChoices, x01Choices, type ChoiceSummary } from '../analysis/choices';
import { aimedDartsOf, MIN_POSITIONED_DARTS, type StoredSession, type VisitDart } from '../calibration';
import { checkoutDrill, type CheckoutDrillConfig, type DrillEvent } from '../checkout-drill/checkout-drill';
import { effectiveEvents, replay } from '../game-mode';
import { setupDrill, type SetupDrillConfig, type SetupEvent } from '../setup-drill/setup-drill';
import { simulateLegStates } from '../x01/bot';
import { dartsIn, x01, type X01Config, type X01Event, type X01State, type Visit as X01Visit } from '../x01/x01';

export interface InsightSession extends StoredSession {
  readonly id: string;
  readonly createdAt: number;
}

export interface InsightOptions {
  /** The player's scatter in mm. */
  readonly sigma: number;
  /** Elliptical scatter with bias, if calibrated from board taps. */
  readonly spec?: ThrowSpec | null;
}

export type Verdict = 'better' | 'worse' | 'as expected' | 'few darts';

export interface TargetInsight {
  readonly aim: string;
  readonly darts: number;
  readonly hits: number;
  readonly rate: number;
  /** Hit rate a player with your scatter would have. */
  readonly expected: number;
  /** Standard score of the difference (how sure it is not luck). */
  readonly z: number;
  readonly verdict: Verdict;
}

export interface DecisionLoss {
  readonly mode: 'checkout' | 'setup';
  readonly score: number;
  readonly chosen: readonly string[];
  readonly best: readonly string[];
  /** Expected visits lost by the choice, compared with the best aims (≥ 0). */
  readonly lost: number;
}

export interface DecisionInsight {
  readonly count: number;
  /** Average visits lost per decision. */
  readonly visitsLost: number;
  readonly checkout: { readonly count: number; readonly visitsLost: number };
  readonly setup: { readonly count: number; readonly visitsLost: number };
  /** Costliest choices first (up to 5). */
  readonly worst: readonly DecisionLoss[];
}

export interface LegShape {
  /** Darts per won leg. */
  readonly dartsPerLeg: number;
  /** Darts thrown above 170 (nothing to finish yet), per won leg. */
  readonly scoringDarts: number;
  /** Darts thrown at 170 or less, per won leg. */
  readonly finishingDarts: number;
}

export interface LegInsight {
  readonly startScore: number;
  readonly played: number;
  readonly won: number;
  readonly yours: LegShape;
  /** A player with your scatter who always picks the best aim (simulated). */
  readonly expected: LegShape;
}

export interface RangeInsight { readonly label: string; readonly from: number; readonly to: number; readonly visits: number; readonly checkouts: number; readonly rate: number | null }

export interface FinishingInsight {
  /** Visits that started on a finish, by range, from every mode (`yourVisits`). */
  readonly ranges: readonly RangeInsight[];
  /** Darts thrown at a one-dart finish per checkout (X01). */
  readonly dartsPerCheckout: number | null;
  /** X01: visits that ended on a score with no three-dart finish (169, 168, 166, 165, 163, 162, 159). */
  readonly bogeyLeaves: number;
  /** Bogey leaves per visit that ended on 170 or less without checking out. */
  readonly bogeyRate: number | null;
}

export interface WarmupInsight {
  readonly sessions: number;
  /** Hit rate (on the target aimed at) over the first 9 darts of a session. */
  readonly firstRate: number;
  readonly restRate: number;
}

export interface MissInsight {
  readonly positioned: number;
  readonly spec: ThrowSpec;
  /** Which way your darts spread most. */
  readonly axis: 'vertical' | 'sideways' | 'round';
  /** Average landing offset per target (mm, + = right / up), targets with 8+ tapped darts. */
  readonly perTarget: readonly { readonly aim: string; readonly n: number; readonly bx: number; readonly by: number }[];
}

export interface PressureSide { readonly visits: number; readonly average: number | null; readonly finishVisits: number; readonly checkoutRate: number | null }
export interface PressureInsight extends PressureSide { readonly normal: PressureSide }

export interface TrendPoint {
  /** Monday 00:00 UTC of the week. */
  readonly week: number;
  readonly darts: number;
  /** X01 three-dart average that week. */
  readonly average: number | null;
  /** Hit rate on the target aimed at. */
  readonly hitRate: number | null;
  readonly doublesRate: number | null;
}

export interface Suggestion {
  readonly text: string;
  readonly why: string;
  /** Practice that starts with one tap (phase 37). */
  readonly practice?: Practice;
  /** Without a practice: the page that helps, e.g. "strategy". */
  readonly route?: string;
}

export interface Insights {
  readonly sessions: number;
  readonly aimedDarts: number;
  readonly level: { readonly sigma: number; readonly nearest: string; readonly description: string };
  readonly targets: readonly TargetInsight[];
  readonly suggestedFavourites: readonly number[];
  readonly decisions: DecisionInsight | null;
  /** Your aims in X01 games priced against the best aim for your scatter (phase 8). */
  readonly aimChoices: ChoiceSummary | null;
  readonly legs: LegInsight | null;
  readonly finishing: FinishingInsight;
  readonly warmup: WarmupInsight | null;
  /** Hit rate on the target by dart of the visit (1st, 2nd, 3rd), when each has 15+ darts. */
  readonly byDart: readonly (number | null)[] | null;
  readonly misses: MissInsight | null;
  /** Every dart tapped on the board, for the throw report and heat map (phase 8). */
  readonly landings: readonly Landing[];
  readonly pressure: PressureInsight | null;
  readonly trend: readonly TrendPoint[];
  readonly suggestions: readonly Suggestion[];
}

const MIN_TARGET_DARTS = 15;
const Z = 1.5;
const WEEK = 7 * 24 * 3600 * 1000;

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const rate = (a: number, b: number) => (b ? a / b : null);

function levelOf(sigma: number) {
  const levels = Object.values(SKILL_LEVELS).sort((a, b) => a.sigma - b.sigma);
  const nearest = levels.reduce((best, l) => (Math.abs(l.sigma - sigma) < Math.abs(best.sigma - sigma) ? l : best));
  const lower = [...levels].reverse().find((l) => l.sigma >= sigma);
  const upper = levels.find((l) => l.sigma <= sigma && l !== lower);
  let description = `about ${nearest.name.toLowerCase()} level`;
  if (sigma < levels[0]!.sigma) description = `beyond ${levels[0]!.name.toLowerCase()} level`;
  else if (sigma > levels[levels.length - 1]!.sigma) description = `below ${levels[levels.length - 1]!.name.toLowerCase()} level`;
  else if (lower && upper && Math.abs(nearest.sigma - sigma) > 1.5) description = `between ${lower.name.toLowerCase()} and ${upper.name.toLowerCase()}`;
  return { sigma, nearest: nearest.id, description };
}

/** Darts per won leg, split at 170. */
function legShape(states: readonly { state: X01State; seat: number }[]) {
  const legs: { darts: number; scoring: number; finishing: number; won: boolean }[] = [];
  for (const { state, seat } of states) {
    const byLeg = new Map<number, { darts: number; scoring: number; finishing: number; won: boolean }>();
    for (const v of state.visits) {
      if (v.player !== seat) continue;
      const l = byLeg.get(v.leg) ?? { darts: 0, scoring: 0, finishing: 0, won: false };
      l.darts += dartsIn(v);
      if (v.totalDarts !== undefined) {
        // A total: all its darts on the side of 170 the visit started on.
        if (v.start > 170) l.scoring += v.totalDarts; else l.finishing += v.totalDarts;
      } else for (const b of v.before) if (b > 170) l.scoring++; else l.finishing++;
      if (v.result === 'checkout') l.won = true;
      byLeg.set(v.leg, l);
    }
    legs.push(...byLeg.values());
  }
  const won = legs.filter((l) => l.won);
  return {
    played: legs.length,
    won: won.length,
    shape: { dartsPerLeg: mean(won.map((l) => l.darts)), scoringDarts: mean(won.map((l) => l.scoring)), finishingDarts: mean(won.map((l) => l.finishing)) },
  };
}

const expectedCache = new Map<string, LegShape>();
function expectedShape(sigma: number, start: number, out: OutRule): LegShape {
  const key = `${Math.round(sigma * 2) / 2}|${start}|${out}`;
  let s = expectedCache.get(key);
  if (!s) {
    s = legShape(simulateLegStates(sigma, start, 40, 7, out).map((state) => ({ state, seat: 0 }))).shape;
    expectedCache.set(key, s);
  }
  return s;
}

interface Tally { visits: number; points: number; darts: number; finishVisits: number; checkouts: number }
const tally = (): Tally => ({ visits: 0, points: 0, darts: 0, finishVisits: 0, checkouts: 0 });
function addVisit(t: Tally, v: X01Visit, out: OutRule) {
  t.visits++;
  t.darts += dartsIn(v);
  t.points += v.result === 'bust' ? 0 : v.scored;
  if (canFinish(v.start, 3, out)) { t.finishVisits++; if (v.result === 'checkout') t.checkouts++; }
}
const side = (t: Tally): PressureSide => ({ visits: t.visits, average: t.darts ? (t.points / t.darts) * 3 : null, finishVisits: t.finishVisits, checkoutRate: rate(t.checkouts, t.finishVisits) });

/** Is the player at `seat` under pressure at the start of this visit: an opponent is on a finish, or it's the deciding leg? */
function underPressure(s: X01State, seat: number): boolean {
  const c = s.config;
  const others = s.players.filter((_, i) => i !== seat);
  if (others.some((p) => p.opened && p.remaining <= 170 && canFinish(p.remaining, 3, c.outRule))) return true;
  const decidingLeg = (c.legsToWinSet > 1 || c.setsToWin > 1) && s.players.every((p) => p.legs === c.legsToWinSet - 1 && p.sets === c.setsToWin - 1);
  return decidingLeg;
}

export function computeInsights(sessions: readonly InsightSession[], o: InsightOptions): Insights {
  const model = throwModelFor({ throwSigma: o.sigma, throwSpec: o.spec ?? null })!;
  const perSession = sessions.map((s) => ({ s, darts: aimedDartsOf(s) }));
  const all: (VisitDart & { createdAt: number })[] = perSession.flatMap(({ s, darts }) => darts.map((d) => ({ ...d, createdAt: s.createdAt })));
  const onTarget = (d: VisitDart) => d.hit === d.aim;

  // Targets: doubles, trebles and the bull, against the model.
  const groups = new Map<Segment, VisitDart[]>();
  for (const d of all) {
    // Doubles and the bull come from the doubles report (it also counts Bob's 27 rounds entered as hit counts).
    if (d.aim.ring === 'S' || d.aim.ring === 'MISS' || d.aim.ring === 'SB' || d.aim.ring === 'D' || d.aim.ring === 'DB') continue;
    const g = groups.get(d.aim);
    if (g) g.push(d); else groups.set(d.aim, [d]); // push, not a copy per dart: linear in your darts
  }
  const targets: TargetInsight[] = [...groups].map(([aim, ds]) => {
    const n = ds.length;
    const hits = ds.filter(onTarget).length;
    const p = Math.min(0.999, Math.max(0.001, model.p(aim, aim)));
    const z = (hits - n * p) / Math.sqrt(n * p * (1 - p));
    const verdict: Verdict = n < MIN_TARGET_DARTS ? 'few darts' : z >= Z ? 'better' : z <= -Z ? 'worse' : 'as expected';
    return { aim: label(aim), darts: n, hits, rate: hits / n, expected: p, z, verdict };
  });
  for (const r of doublesReport(sessions, model).doubles) {
    targets.push({ aim: r.double, darts: r.darts, hits: r.hits, rate: r.rate, expected: r.expected, z: r.z, verdict: r.darts < MIN_TARGET_DARTS ? 'few darts' : r.verdict });
  }
  targets.sort((a, b) => b.darts - a.darts);
  const suggestedFavourites = targets
    .filter((t) => t.verdict === 'better' && /^D\d+$/.test(t.aim))
    .sort((a, b) => b.z - a.z)
    .map((t) => Number(t.aim.slice(1)));

  // Decisions: routes and set-ups chosen in quizzes, priced in expected visits with the leg engine.
  const losses: DecisionLoss[] = [];
  const price = (mode: DecisionLoss['mode'], score: number, chosen: readonly string[], out: OutRule) => {
    const segs = chosen.map((c) => parseSegment(c));
    if (!segs.length || segs.some((x) => !x) || score > 1001) return;
    const solver = legSolver(model, out);
    const best = adviseLeg(score, 3, { throwModel: model, outRule: out });
    const lost = Math.max(0, solver.followValue(segs as Segment[], score) - solver.visits(score));
    losses.push({ mode, score, chosen, best: best.aims.map(label), lost });
  };
  for (const s of sessions) {
    if (s.modeId === checkoutDrill.id) {
      const cfg = s.config as CheckoutDrillConfig;
      if (cfg.style !== 'quiz') continue;
      const st = replay(checkoutDrill, cfg, s.events as DrillEvent[]);
      for (const r of st.history) if (r.answer && r.outcome !== 'skipped') price('checkout', r.score, r.answer, cfg.outRule);
    } else if (s.modeId === setupDrill.id) {
      const cfg = s.config as SetupDrillConfig;
      if (cfg.style !== 'quiz') continue;
      const st = replay(setupDrill, cfg, s.events as SetupEvent[]);
      for (const r of st.history) if (r.answer && r.outcome !== 'skipped') price('setup', r.start, r.answer, cfg.outRule);
    }
  }
  const perGame = sessions.map((s) => x01Choices(s, model)).filter((cs) => cs.length);
  const aimChoices = perGame.length
    ? summariseChoices(perGame.flat(), perGame.reduce((n, cs) => n + new Set(cs.map((c) => c.leg)).size, 0))
    : null;
  const part = (m: DecisionLoss['mode']) => {
    const ls = losses.filter((l) => l.mode === m);
    return { count: ls.length, visitsLost: mean(ls.map((l) => l.lost)) };
  };
  const decisions: DecisionInsight | null = losses.length
    ? {
      count: losses.length,
      visitsLost: mean(losses.map((l) => l.lost)),
      checkout: part('checkout'),
      setup: part('setup'),
      worst: [...losses].filter((l) => l.lost > 0.005).sort((a, b) => b.lost - a.lost).slice(0, 5),
    }
    : null;

  // X01: legs, finishing, pressure.
  const x01Games: { state: X01State; seat: number; pressure: Set<number> }[] = [];
  for (const s of sessions) {
    if (s.modeId !== x01.id) continue;
    const cfg = s.config as X01Config;
    const seat = s.seat ?? 0;
    let state = x01.init(cfg);
    const pressure = new Set<number>();
    const check = () => {
      if (state.winner === null && state.current === seat && state.visit.darts.length === 0 && state.players.length > 1 && underPressure(state, seat)) pressure.add(state.visits.length);
    };
    check();
    for (const e of effectiveEvents<X01Event>(s.events as X01Event[])) {
      state = x01.apply(state, e);
      check();
    }
    x01Games.push({ state, seat, pressure });
  }

  let legs: LegInsight | null = null;
  if (x01Games.length) {
    const starts = new Map<number, number>();
    for (const g of x01Games) starts.set(g.state.config.startScore, (starts.get(g.state.config.startScore) ?? 0) + 1);
    const startScore = [...starts].sort((a, b) => b[1] - a[1])[0]![0];
    const games = x01Games.filter((g) => g.state.config.startScore === startScore);
    const out = games[0]!.state.config.outRule;
    const mine = legShape(games);
    if (mine.won > 0) legs = { startScore, played: mine.played, won: mine.won, yours: mine.shape, expected: expectedShape(o.sigma, startScore, out) };
  }

  const RANGES = [{ label: '2–40', from: 2, to: 40 }, { label: '41–100', from: 41, to: 100 }, { label: '101–170', from: 101, to: 170 }];
  const ranges = RANGES.map((r) => ({ ...r, visits: 0, checkouts: 0 }));
  const inRange = (score: number) => ranges.find((r) => score >= r.from && score <= r.to);
  let atDouble = 0, x01Checkouts = 0, bogeys = 0, lowEnds = 0;
  const pressureT = tally(), normalT = tally();
  let multiPlayer = false;
  for (const g of x01Games) {
    const out = g.state.config.outRule;
    if (g.state.players.length > 1) multiPlayer = true;
    g.state.visits.forEach((v, k) => {
      if (v.player !== g.seat) return;
      if (g.state.players.length > 1) addVisit(g.pressure.has(k) ? pressureT : normalT, v, out);
      for (const b of v.before) if (b >= 2 && b <= 170 && minDartsToFinish(b, out) === 1) atDouble++;
      if (v.result === 'checkout') x01Checkouts++;
      const end = v.result === 'bust' ? v.start : v.start - v.scored;
      if (v.result !== 'checkout' && end >= 2 && end <= 170) {
        lowEnds++;
        if (!canFinish(end, 3, out)) bogeys++;
      }
    });
  }
  for (const s of sessions) {
    for (const v of yourVisits(s)) {
      if (v.start === null || !canFinish(v.start, v.darts, v.rule!)) continue;
      const r = inRange(v.start);
      if (r) { r.visits++; if (v.checkedOut) r.checkouts++; }
    }
  }
  const finishing: FinishingInsight = {
    ranges: ranges.map((r) => ({ ...r, rate: rate(r.checkouts, r.visits) })),
    dartsPerCheckout: x01Checkouts ? atDouble / x01Checkouts : null,
    bogeyLeaves: bogeys,
    bogeyRate: rate(bogeys, lowEnds),
  };
  const pressure: PressureInsight | null = multiPlayer && pressureT.visits ? { ...side(pressureT), normal: side(normalT) } : null;

  // Warm-up and rhythm.
  const warm = perSession.filter((p) => p.darts.length >= 18);
  const warmup: WarmupInsight | null = warm.length >= 2
    ? {
      sessions: warm.length,
      firstRate: mean(warm.flatMap((p) => p.darts.slice(0, 9).map((d) => (onTarget(d) ? 1 : 0)))),
      restRate: mean(warm.flatMap((p) => p.darts.slice(9).map((d) => (onTarget(d) ? 1 : 0)))),
    }
    : null;
  const byIndex = [0, 1, 2].map((i) => all.filter((d) => d.dartInVisit === i));
  const byDart = byIndex.every((ds) => ds.length >= 15) ? byIndex.map((ds) => mean(ds.map((d) => (onTarget(d) ? 1 : 0)))) : null;

  // Misses from board taps.
  const tapped = all.filter((d) => d.at).map((d) => ({ aim: d.aim, x: d.at!.x, y: d.at!.y }));
  const fit = fitScatter(tapped);
  let misses: MissInsight | null = null;
  if (fit.darts >= MIN_POSITIONED_DARTS) {
    const spec = { sx: fit.sx, sy: fit.sy, bx: fit.bx, by: fit.by };
    const axis = spec.sy / spec.sx >= 1.25 ? 'vertical' : spec.sx / spec.sy >= 1.25 ? 'sideways' : 'round';
    const byAim = new Map<Segment, { x: number; y: number }[]>();
    for (const d of tapped) {
      if (d.aim.ring === 'S' || d.aim.ring === 'MISS') continue;
      const g = byAim.get(d.aim);
      if (g) g.push(d); else byAim.set(d.aim, [d]);
    }
    const perTarget = [...byAim].filter(([, ds]) => ds.length >= 8).map(([aim, ds]) => {
      const f = fitScatter(ds.map((d) => ({ aim, x: d.x, y: d.y })));
      return { aim: label(aim), n: ds.length, bx: f.bx, by: f.by };
    }).sort((a, b) => b.n - a.n);
    misses = { positioned: fit.darts, spec, axis, perTarget };
  }

  // Weekly trend.
  const weekOf = (t: number) => {
    const d = new Date(t);
    const day = (d.getUTCDay() + 6) % 7;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
  };
  const weeks = new Map<number, { darts: VisitDart[]; points: number; x01Darts: number }>();
  const bucket = (t: number) => {
    const w = weekOf(t);
    let b = weeks.get(w);
    if (!b) weeks.set(w, (b = { darts: [], points: 0, x01Darts: 0 }));
    return b;
  };
  for (const d of all) bucket(d.createdAt).darts.push(d);
  sessions.forEach((s) => {
    if (s.modeId !== x01.id) return;
    const g = x01Games.find((x) => x.state.config === (s.config as X01Config));
    if (!g) return;
    const b = bucket(s.createdAt);
    for (const v of g.state.visits) if (v.player === g.seat) { b.x01Darts += dartsIn(v); b.points += v.result === 'bust' ? 0 : v.scored; }
  });
  const trend: TrendPoint[] = [...weeks].sort((a, b) => a[0] - b[0]).slice(-12).map(([week, b]) => {
    const doubles = b.darts.filter((d) => d.aim.ring === 'D' || d.aim.ring === 'DB');
    return {
      week,
      darts: b.darts.length + b.x01Darts,
      average: b.x01Darts ? (b.points / b.x01Darts) * 3 : null,
      hitRate: b.darts.length ? mean(b.darts.map((d) => (onTarget(d) ? 1 : 0))) : null,
      doublesRate: doubles.length ? mean(doubles.map((d) => (onTarget(d) ? 1 : 0))) : null,
    };
  });

  // What to practise.
  const suggestions: Suggestion[] = [];
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  /** A practice, or the page to choose one on when there is nothing exact to drill. */
  const or = (practice: Practice | null, route: string) => (practice ? { practice } : { route });
  /** The scores that cost the most, once each. */
  const costliest = (xs: readonly { score: number; lost: number }[]) =>
    [...new Set(xs.filter((x) => x.lost > 0.005).sort((a, b) => b.lost - a.lost).map((x) => x.score))].slice(0, 6);
  const quizLosses = (mode: DecisionLoss['mode']) => costliest(losses.filter((l) => l.mode === mode));
  for (const t of targets.filter((x) => x.verdict === 'worse').sort((a, b) => a.z - b.z).slice(0, 2)) {
    suggestions.push({
      text: `Practise ${t.aim}`,
      why: `You hit it ${pct(t.rate)} of the time; with your scatter ${pct(t.expected)} is normal.`,
      ...or(practiseTargets([t.aim]), 'play/around-the-clock'),
    });
  }
  if (suggestedFavourites.length) {
    suggestions.push({
      text: `Make ${suggestedFavourites.slice(0, 2).map((d) => `D${d}`).join(' and ')} favourite double${suggestedFavourites.length > 1 ? 's' : ''}`,
      why: 'You hit them clearly more often than your scatter predicts; routes can lean towards them.',
      route: 'strategy',
    });
  }
  if (decisions && decisions.checkout.count && decisions.checkout.visitsLost > 0.03) {
    suggestions.push({ text: 'Learn the checkout routes', why: `Your route choices cost ${decisions.checkout.visitsLost.toFixed(2)} visits per finish on average.`, ...or(practiseFinishes(quizLosses('checkout'), { style: 'quiz' }), 'train') });
  }
  if (aimChoices && aimChoices.legs >= 3 && aimChoices.lost / aimChoices.legs > 0.05) {
    const worst = (['scoring', 'setup', 'checkout'] as const).reduce((a, b) => (aimChoices.byPhase[b].lost > aimChoices.byPhase[a].lost ? b : a));
    suggestions.push({
      text: worst === 'checkout' ? 'Learn the checkout routes' : worst === 'setup' ? 'Practise set-ups' : 'Check what you aim at when scoring',
      why: `Your aims in X01 cost ${(aimChoices.lost / aimChoices.legs).toFixed(2)} visits per leg, most of it ${worst === 'scoring' ? 'when scoring' : worst === 'setup' ? 'setting up finishes' : 'on checkouts'}.`,
      // Aiming is the weakness: simulated checkouts grade every aim, also after a miss.
      ...(worst === 'scoring' ? { route: 'aim' } : worst === 'setup' ? or(practiseSetups(undefined, { style: 'quiz' }), 'setup-train')
        : or(practiseFinishes(costliest(perGame.flat().filter((c) => c.phase === 'checkout').map((c) => ({ score: c.remaining, lost: c.lost }))), { style: 'sim' }), 'train')),
    });
  }
  if (decisions && decisions.setup.count && decisions.setup.visitsLost > 0.03) {
    suggestions.push({ text: 'Practise set-ups', why: `Your set-up choices cost ${decisions.setup.visitsLost.toFixed(2)} visits each on average.`, ...or(practiseSetups(quizLosses('setup'), { style: 'quiz' }), 'setup-train') });
  }
  if (legs && legs.won >= 3) {
    const scoring = legs.yours.scoringDarts - legs.expected.scoringDarts;
    const fin = legs.yours.finishingDarts - legs.expected.finishingDarts;
    if (fin > 1.5 && fin >= scoring) {
      const stats = boardFinishStats(sessions, model);
      const weak = weakestFinishes(stats, { limit: 8 }).map((s) => s.score);
      const practice = practiseFinishes(weak, { weights: weaknessWeights(stats, weak) }) ?? practiseFinishes([40, 50, 60, 70, 80]);
      suggestions.push({ text: 'Work on finishing', why: `You need ${fin.toFixed(1)} more darts from 170 down than a player with your scatter.`, ...or(practice, 'train') });
    } else if (scoring > 1.5) suggestions.push({ text: 'Work on scoring', why: `You need ${scoring.toFixed(1)} more darts to get to 170 than a player with your scatter.`, practice: practiseScoring(bestScoringAims(model)[0]!.aim) });
  }
  const bogeyRate = finishing.bogeyRate;
  if (bogeyRate !== null && lowEnds >= 10 && bogeyRate > 0.1) {
    suggestions.push({ text: 'Avoid bogey leaves', why: `${pct(bogeyRate)} of your visits ending on 170 or less left no finish.`, ...or(practiseSetups(), 'setup-train') });
  }
  if (warmup && warmup.restRate - warmup.firstRate > 0.08) {
    suggestions.push({ text: 'Warm up before you count', why: `Your first 9 darts hit ${pct(warmup.firstRate)}, later ${pct(warmup.restRate)}.`, practice: WARM_UP });
  }
  if (misses && Math.abs(misses.spec.by) >= 3) {
    suggestions.push({ text: `You land ${Math.abs(misses.spec.by).toFixed(0)} mm ${misses.spec.by < 0 ? 'low' : 'high'} on average`, why: 'A steady offset is easier to fix than scatter: adjust your aim point or release.', route: 'strategy' });
  }
  if (pressure && pressure.normal.average !== null && pressure.average !== null && pressure.visits >= 10 && pressure.normal.average - pressure.average > 6) {
    suggestions.push({ text: 'Practise under pressure', why: `Your average drops from ${pressure.normal.average.toFixed(1)} to ${pressure.average.toFixed(1)} when the opponent is on a finish.`, ...or(practiseDuel(41, 100), 'play/finish-duel') });
  }

  return {
    sessions: sessions.length,
    aimedDarts: all.length,
    landings: sessions.flatMap((s) => landingsOf(s)),
    level: levelOf(o.spec ? Math.sqrt(o.spec.sx * o.spec.sy) : o.sigma),
    targets, suggestedFavourites, decisions, aimChoices, legs, finishing, warmup, byDart, misses, pressure, trend, suggestions,
  };
}
