/**
 * Computer opponent: aims with the leg engine (fewest expected visits) and lands where its throw model says,
 * drawn with a seeded RNG. Its darts are stored as ordinary events, so replays and undo stay deterministic.
 */
import { BULL, D, LEG_MAX_SCORE, T, gaussianModel, label, legSolver, type OutRule, type Segment, type ThrowModel } from '@dft/core';
import { effectiveEvents, type CommonEvent } from '../game-mode';
import { nextRandom } from '../rng';
import { sampleSegment as sample } from '../simulate';
import { dartsIn, x01, type X01Config, type X01State } from './x01';

export function isBotTurn(s: X01State): boolean {
  return s.winner === null && s.config.bots?.[s.current] !== undefined;
}

/** The aim with the fewest expected visits to finish. */
export function engineAim(model: ThrowModel, outRule: OutRule, remaining: number, dartsLeft: number, visitStart: number): Segment {
  return legSolver(model, outRule).ranked(remaining, dartsLeft, visitStart)[0]?.aim ?? BULL;
}

/** Undos that take back your last entry together with the computer's darts after it; 0 while you have none. */
export function undoCount(events: readonly ({ readonly type: string; readonly bot?: boolean } | CommonEvent)[]): number {
  const live = effectiveEvents<{ type: string; bot?: boolean }>(events);
  let n = 0;
  while (n < live.length && live[live.length - 1 - n]!.bot) n++;
  return n < live.length ? n + 1 : 0;
}

/** Where a computer player aims: the leg engine's best aim (getting in first under double / master in). */
function botAim(s: X01State, model: ThrowModel): Segment {
  const p = s.players[s.current]!;
  if (!p.opened) return s.config.inRule === 'master' ? T(20) : D(20);
  const dartsLeft = 3 - s.visit.darts.length;
  if (s.visit.start > LEG_MAX_SCORE) return T(20);
  return engineAim(model, s.config.outRule, p.remaining, dartsLeft, s.visit.start);
}

/** The darts the computer player throws for the rest of its current visit (deterministic per game state). */
export function botDarts(s: X01State): string[] {
  if (!isBotTurn(s)) return [];
  const sigma = s.config.bots![s.current]!;
  const model = gaussianModel(sigma);
  let rng = ((s.config.seed ?? 1) * 7919 + s.visits.length * 104729 + s.leg * 1299709 + s.visit.darts.length) >>> 0;
  const out: string[] = [];
  let state = s;
  const who = s.current;
  const visitCount = s.visits.length;
  while (state.current === who && state.visits.length === visitCount && state.winner === null && out.length < 3) {
    const r = nextRandom(rng);
    rng = r.state;
    const hit = label(sample(model, botAim(state, model), r.value));
    out.push(hit);
    state = x01.apply(state, { type: 'dart', hit, bot: true });
  }
  return out;
}

/** Play `legs` solo legs with a computer player of scatter `sigma`; returns the finished game states. */
export function simulateLegStates(sigma: number, startScore: number, legs: number, seed = 1, outRule: X01Config['outRule'] = 'double'): X01State[] {
  const out: X01State[] = [];
  for (let i = 0; i < legs; i++) {
    const cfg: X01Config = { startScore, inRule: 'straight', outRule, players: ['Bot'], legsToWinSet: 1, setsToWin: 1, hints: false, bots: { 0: sigma }, seed: seed + i * 31 };
    let s = x01.init(cfg);
    let guard = 0;
    while (s.winner === null && guard++ < 400) {
      for (const hit of botDarts(s)) s = x01.apply(s, { type: 'dart', hit, bot: true });
    }
    out.push(s);
  }
  return out;
}

/** Play `legs` solo legs with a computer player of scatter `sigma`, for measuring levels. */
export function simulateLegs(sigma: number, startScore: number, legs: number, seed = 1): { averageDarts: number } {
  const states = simulateLegStates(sigma, startScore, legs, seed);
  const total = states.reduce((n, s) => n + s.visits.reduce((m, v) => m + dartsIn(v), 0), 0);
  return { averageDarts: total / legs };
}
