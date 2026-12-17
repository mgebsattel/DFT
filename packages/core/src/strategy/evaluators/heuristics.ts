import { segmentDistance } from '../../board/board-layout';
import { label, type Segment } from '../../board/segment';
import { formatRoute, type Route } from '../../solver/enumerate';
import { MISS_RATE } from '../miss-model';
import { missBranches, type MissBranch } from '../simulate';
import type { EvalContext, EvalResult, Evaluator, Scored } from './types';

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;
const last = (r: Route): Segment => r[r.length - 1]!;
const q = (r: Route): string => `"${formatRoute(r)}"`;

// ─── Fewest darts ──────────────────────────────────────────────────────────────

export const fewestDarts: Evaluator<{ darts: number; spare: number }> = {
  id: 'fewest-darts',
  label: 'Fewest darts',
  evaluate(route, ctx) {
    const darts = route.length;
    const spare = ctx.dartsLeft - darts;
    const score = ctx.dartsLeft <= 1 ? 1 : spare / (ctx.dartsLeft - 1);
    return { score, detail: `${plural(darts, 'dart')}${spare > 0 ? `, ${spare} spare` : ''}`, evidence: { darts, spare } };
  },
  explainAdvantage(b, w) {
    const extra = w.result.evidence.darts - b.result.evidence.darts;
    return `${q(b.route)} needs ${plural(b.result.evidence.darts, 'dart')}, ${q(w.route)} needs ${w.result.evidence.darts}: ` +
      `that's ${plural(extra, 'extra dart')} at the double if the first attempt misses.`;
  },
};

// ─── Double quality ────────────────────────────────────────────────────────────

interface DoubleEvidence { finisher: Segment; chain: number[]; halvings: number }

function halvingChain(n: number): number[] {
  const chain = [n];
  while (n % 2 === 0) { n /= 2; chain.push(n); }
  return chain;
}

function doubleText(e: DoubleEvidence): string {
  const f = e.finisher;
  if (f.ring === 'DB') return 'Bull: a miss into the 25 leaves 25, which is odd and needs a setup dart';
  if (f.ring !== 'D') return `${label(f)} (not a double finish)`;
  if (e.halvings === 0) return `${label(f)}: a miss into S${f.number} leaves ${f.number}, which is odd and needs a setup dart`;
  return `${label(f)}: a miss into the single still leaves a double (${e.chain.map((n) => `D${n}`).join(' → ')})`;
}

export const MAX_USEFUL_HALVINGS = 4;

export const doubleQuality: Evaluator<DoubleEvidence> = {
  id: 'double-quality',
  label: 'Finishing double',
  evaluate(route) {
    const f = last(route);
    let evidence: DoubleEvidence;
    let score: number;
    if (f.ring === 'D') {
      const chain = halvingChain(f.number!);
      evidence = { finisher: f, chain, halvings: chain.length - 1 };
      // Within a visit you get at most two more darts at a double, so halvings beyond two add nothing.
      score = Math.min(evidence.halvings, MAX_USEFUL_HALVINGS) / MAX_USEFUL_HALVINGS;
    } else {
      evidence = { finisher: f, chain: [], halvings: 0 };
      score = f.ring === 'DB' ? 0 : 0.5; // non-double finishes (master/straight out) are neutral
    }
    return { score, detail: doubleText(evidence), evidence };
  },
  explainAdvantage(b, w) {
    const be = b.result.evidence, we = w.result.evidence;
    const how = (e: DoubleEvidence) =>
      e.halvings > 0
        ? `survives ${plural(e.halvings, 'miss')} into the single (${e.chain.map((n) => `D${n}`).join(' → ')})`
        : `leaves an odd number after one miss into the ${e.finisher.ring === 'DB' ? '25' : 'single'}`;
    return `${label(be.finisher)} ${how(be)}; ${label(we.finisher)} ${how(we)}.`;
  },
};

// ─── Miss tolerance ────────────────────────────────────────────────────────────

interface MissEvidence { branches: MissBranch[]; setupDarts: number }

const resultText: Record<MissBranch['result'], (b: MissBranch) => string> = {
  finished: () => 'which still checks out',
  bust: () => 'a bust',
  'on-finish': (b) => `still a finish with ${plural(b.dartsLeftAfter, 'dart')} left`,
  'next-visit-finish': (b) => (b.dartsLeftAfter === 0 ? 'a finish for next visit' : `no finish with ${plural(b.dartsLeftAfter, 'dart')}, only next visit`),
  'no-finish': () => 'no finish at all',
};

export function describeBranch(b: MissBranch): string {
  const where = b.outcome.segment.ring === 'MISS' ? 'goes outside' : `lands in ${label(b.outcome.segment)}`;
  if (b.result === 'bust') return `${label(b.aim)} ${where}: bust`;
  if (b.result === 'finished') return `${label(b.aim)} ${where}: checks out anyway`;
  return `${label(b.aim)} ${where}: ${b.leave} left, ${resultText[b.result](b)}`;
}

function worstBranch(branches: MissBranch[]): MissBranch | undefined {
  return [...branches].sort((a, b) => a.value - b.value || b.outcome.weight - a.outcome.weight)[0];
}

export const missTolerance: Evaluator<MissEvidence> = {
  id: 'miss-tolerance',
  label: 'Miss tolerance',
  evaluate(route, ctx) {
    const setupDarts = route.length - 1;
    const branches = missBranches(route, ctx.remaining, ctx.dartsLeft, ctx.outRule).filter((b) => b.dartIndex < setupDarts);
    if (setupDarts === 0) return { score: 1, detail: 'no setup dart to miss', evidence: { branches, setupDarts } };
    // Per setup dart: the chance the plan survives it = hit, or miss but still on a finish.
    // Weighting by how often the target is missed keeps a safe single from being judged
    // as harshly as a treble with the same bad misses.
    let total = 0;
    for (let i = 0; i < setupDarts; i++) {
      const tolerance = branches.filter((b) => b.dartIndex === i).reduce((s, b) => s + b.outcome.weight * b.value, 0);
      total += 1 - MISS_RATE[route[i]!.ring] * (1 - tolerance);
    }
    const score = total / setupDarts;
    const worst = worstBranch(branches);
    const detail = !worst || worst.value === 1 ? 'every typical setup miss still leaves a finish' : `worst case: ${describeBranch(worst)}`;
    return { score, detail, evidence: { branches, setupDarts } };
  },
  explainAdvantage(b, w) {
    const worst = worstBranch(w.result.evidence.branches);
    const pct = (s: Scored) => `${Math.round(s.result.score * 100)}%`;
    const betterPart = b.result.evidence.setupDarts === 0
      ? `${q(b.route)} has no setup dart that can go wrong`
      : b.result.score >= 0.999
        ? `with ${q(b.route)} every typical setup miss still leaves a finish`
        : `${q(b.route)} copes better with misses (${pct(b)} vs ${pct(w)})`;
    return worst ? `${betterPart}. On ${q(w.route)}: if ${describeBranch(worst)}.` : `${betterPart}.`;
  },
};

// ─── Target size ───────────────────────────────────────────────────────────────

/**
 * Relative hit rate of each kind of target for a typical club player (single = 1).
 * Area alone would rate a double above a treble, but players practise trebles far more,
 * so trebles and doubles are treated as equally hard. A later ThrowModel replaces this table.
 */
export const TARGET_EASE: Readonly<Record<Segment['ring'], number>> = Object.freeze({
  S: 1, SB: 0.5, T: 0.35, D: 0.35, DB: 0.2, MISS: 0,
});

/** Setup darts aimed at a double sit on the edge of the board: half the misses score nothing. */
export const SETUP_ON_DOUBLE_FACTOR = 0.5;

/**
 * The bull as a set-up dart: only the 50 sets up the planned double, and a miss lands in the 25 or any
 * single around it, so the one-dart finish is gone. Counts it a bit harder than a bull to finish on.
 * Changes one chart score (82: T14 D20 over Bull D16, both on the chart); see the route-quality suite.
 */
export const SETUP_ON_BULL_FACTOR = 0.7;

const RING_WORD: Record<Segment['ring'], string> = { S: 'single', D: 'double', T: 'treble', SB: '25', DB: 'bull', MISS: 'miss' };
const ringWords = (r: Route): string => r.map((s) => RING_WORD[s.ring]).join(' + ');

interface SizeEvidence {
  /** Per dart: relative chance of hitting the target. */
  ease: number[];
}

export const targetSize: Evaluator<SizeEvidence> = {
  id: 'target-size',
  label: 'Target size',
  evaluate(route) {
    // Plain hit difficulty only; what a miss costs is the miss-tolerance criterion's job.
    const ease = route.map((s, i) =>
      TARGET_EASE[s.ring] * (i < route.length - 1 ? (s.ring === 'D' ? SETUP_ON_DOUBLE_FACTOR : s.ring === 'DB' ? SETUP_ON_BULL_FACTOR : 1) : 1),
    );
    // Count "hard hits": a double or treble counts 1, a single ~0, the bull ~1.5 (log scale of
    // the hit chance). Every dart has to hit, so they add up. One hard hit (any double finish) = 1,
    // each extra hard hit costs a third.
    const hardHits = ease.reduce((sum, e) => sum + Math.log(e) / Math.log(TARGET_EASE.D), 0);
    const score = Math.max(0, Math.min(1, 1 - (hardHits - 1) / 3));
    return { score, detail: ringWords(route), evidence: { ease } };
  },
  explainAdvantage(b, w) {
    return `${q(b.route)} aims at easier targets (${ringWords(b.route)}) than ${q(w.route)} (${ringWords(w.route)}).`;
  },
};

// ─── Board flow ────────────────────────────────────────────────────────────────

function close(a: Segment, b: Segment): boolean {
  if (a.number === null || b.number === null) return a.number === b.number; // bull ↔ bull
  return segmentDistance(a.number, b.number) <= 1;
}

export const boardFlow: Evaluator<{ closeMoves: number; moves: number }> = {
  id: 'board-flow',
  label: 'Board flow',
  evaluate(route) {
    const moves = route.length - 1;
    let closeMoves = 0;
    for (let i = 1; i < route.length; i++) if (close(route[i - 1]!, route[i]!)) closeMoves++;
    const score = moves === 0 ? 1 : closeMoves / moves;
    const detail = moves === 0 ? 'one target' : closeMoves === moves ? 'stays in one area of the board' : 'moves across the board';
    return { score, detail, evidence: { closeMoves, moves } };
  },
  explainAdvantage(b, w) {
    if (b.result.evidence.moves === 0) return `${q(b.route)} is a single target, no re-aiming; ${q(w.route)} makes you move across the board.`;
    return `${q(b.route)} keeps you in one area of the board, ${q(w.route)} makes you re-aim across it.`;
  },
};

// ─── Personal preference ───────────────────────────────────────────────────────

const doubleNumber = (s: Segment): number | null => (s.ring === 'DB' ? 25 : s.ring === 'D' ? s.number : null);

export const preference: Evaluator<{ favourite: boolean }> = {
  id: 'preference',
  label: 'Your favourites',
  evaluate(route, ctx: EvalContext): EvalResult<{ favourite: boolean }> {
    const n = doubleNumber(last(route));
    const favourite = n !== null && ctx.profile.favouriteDoubles.includes(n);
    return { score: favourite ? 1 : 0, detail: favourite ? `${label(last(route))} is one of your favourite doubles` : '', evidence: { favourite } };
  },
  explainAdvantage(b) {
    return `${q(b.route)} finishes on ${label(last(b.route))}, one of your favourite doubles.`;
  },
};

// ─── Your measured doubles (phase 15) ─────────────────────────────────────────

/** How far a ratio moves the score: 1.6 (or more) → 1, 1 → 0.5, 0.4 (or less) → 0. */
const RATIO_SPAN = 1.2;

interface DoublesEvidence { double: string | null; ratio: number | null }

export const yourDoubles: Evaluator<DoublesEvidence> = {
  id: 'your-doubles',
  label: 'Your doubles',
  evaluate(route, ctx: EvalContext): EvalResult<DoublesEvidence> {
    const ratios = ctx.profile.doubleRatios;
    const fin = last(route);
    const n = doubleNumber(fin);
    // Without measured doubles every route scores the same (0), so the ranking is untouched.
    if (!ratios || !Object.keys(ratios).length || n === null) return { score: 0, detail: '', evidence: { double: n === null ? null : label(fin), ratio: null } };
    const ratio = ratios[n] ?? null;
    const score = Math.max(0, Math.min(1, 0.5 + ((ratio ?? 1) - 1) / RATIO_SPAN));
    const detail = ratio === null ? '' : ratio >= 1 ? `you hit ${label(fin)} ${ratio.toFixed(2)}× as often as your scatter predicts` : `you hit ${label(fin)} only ${ratio.toFixed(2)}× as often as your scatter predicts`;
    return { score, detail, evidence: { double: label(fin), ratio } };
  },
  explainAdvantage(b, w) {
    const rb = b.result.evidence.ratio ?? 1, rw = w.result.evidence.ratio ?? 1;
    const db = b.result.evidence.double, dw = w.result.evidence.double;
    return `${q(b.route)} finishes on ${db}, ${q(w.route)} on ${dw}: from your darts you hit ${db} ${rb.toFixed(2)}× and ${dw} ${rw.toFixed(2)}× as often as your scatter predicts.`;
  },
};

export const HEURISTIC_EVALUATORS: readonly Evaluator[] = Object.freeze([
  fewestDarts, doubleQuality, missTolerance, targetSize, boardFlow, preference, yourDoubles,
] as Evaluator[]);
