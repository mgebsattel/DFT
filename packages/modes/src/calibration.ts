/**
 * Calibration data: darts a player threw at the board, paired with the target they were most likely aiming at.
 * The aim is stored with each dart since phase 8: the plan or hint shown (the first dart of the recommended route,
 * re-planned after every dart), the target in Around the Clock, the double in Bob's 27. Older sessions get it
 * by replay. Players who ignore the plan make this noisier.
 */
import { cachedForSession } from './session-cache';
import { BULL, S, SKILL_LEVELS, T, fitScatter, fitThrowModel, gaussianModel, parseSegment, type AimedDart, type ThrowSpec } from '@dft/core';
import { checkoutDrill, type CheckoutDrillConfig, type DrillEvent } from './checkout-drill/checkout-drill';
import { effectiveEvents } from './game-mode';
import { x01, type X01Config, type X01Event } from './x01/x01';
import { setupDrill, type SetupDrillConfig, type SetupEvent } from './setup-drill/setup-drill';
import { aroundTheClock, atcAim, type AroundTheClockConfig, type AroundTheClockEvent } from './training/around-the-clock';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneEvent } from './training/one-twenty-one';
import { finishDuel, type FinishDuelConfig, type FinishDuelEvent } from './training/finish-duel';
import { scoring, type ScoringConfig, type ScoringEvent } from './training/scoring';
import { bobs27, bobsAim, type Bobs27Config, type Bobs27Event } from './training/bobs-27';
import { cricket, cricketMarks, type CricketConfig, type CricketEvent } from './training/cricket';

export interface StoredSession {
  readonly modeId: string;
  readonly config: unknown;
  readonly events: readonly unknown[];
  /** Which player is you in a multi-player game (phase 7); 0 when absent. */
  readonly seat?: number;
}

/** An aimed dart with where it fell in its visit (0–2). */
export interface VisitDart extends AimedDart { readonly dartInVisit: number }

export function aimedDarts(sessions: readonly StoredSession[]): AimedDart[] {
  return sessions.flatMap((s) => aimedDartsOf(s));
}

/** A dart from any game: what it hit, where it landed (board input), what was aimed at (null = unknown). */
export interface ThrownDart {
  readonly hit: string;
  readonly at?: { readonly x: number; readonly y: number };
  readonly aim: string | null;
  readonly dartInVisit: number;
}

/**
 * Your darts in one session, in order, in every mode. The aim is the one stored with the dart (phase 8) or, for
 * older sessions, the plan shown at that moment. In Cricket the number is your choice, so only a stored aim counts
 * (phase 40), and a suggestion the dart can't have been meant for doesn't: you went for another number and didn't say so.
 */
const DARTS_IN_VISIT = 3;

export function thrownDarts(s: StoredSession): readonly ThrownDart[] {
  return cachedForSession(s, 'darts', () => thrownDartsOf(s));
}

/** A hit on another Cricket number this many times likelier as that number's own dart was meant for it. */
const MEANT_FOR_IT = 50;

/**
 * Was a Cricket dart meant for the suggestion? Not if it is on another number you could have gone for (S20 while the hint
 * said T18) and hardly ever gets there from the suggestion, nor if it can't get there at all. Misses on the numbers in
 * between count: without them your scatter would look better than it is. Judged at club scatter or yours, the wider one.
 */
function meantFor(c: CricketConfig, aim: string, hit: string): boolean {
  const a = parseSegment(aim), h = parseSegment(hit);
  if (!a || !h) return false;
  const model = gaussianModel(Math.max(SKILL_LEVELS.club.sigma, c.throwSpec ? Math.max(c.throwSpec.sx, c.throwSpec.sy) : c.throwSigma ?? 0));
  const n = cricketMarks(h).number;
  if (n === null || n === cricketMarks(a).number) return gaussianModel(1.5 * model.sigma).p(a, h) > 0;
  const own = Math.max(...(n === 25 ? [BULL] : [T(n), S(n)]).map((x) => model.p(x, h)));
  return model.p(a, h) * MEANT_FOR_IT >= own;
}

function thrownDartsOf(s: StoredSession): ThrownDart[] {
  const out: ThrownDart[] = [];
  const push = (e: { hit: string; at?: { x: number; y: number }; aim?: string }, aim: () => string | null, dartInVisit: number) =>
    out.push({ hit: e.hit, aim: e.aim ?? aim(), dartInVisit, ...(e.at ? { at: e.at } : {}) });
  if (s.modeId === checkoutDrill.id) {
    const cfg = s.config as CheckoutDrillConfig;
    if (cfg.style !== 'board') return out;
    let state = checkoutDrill.init(cfg);
    for (const e of effectiveEvents(s.events as DrillEvent[])) {
      if (e.type === 'dart') push(e, () => checkoutDrill.plan(state)?.[0] ?? null, state.current ? cfg.dartsPerVisit - state.current.dartsLeft : 0);
      state = checkoutDrill.apply(state, e);
    }
  } else if (s.modeId === x01.id) {
    // X01: your darts; the aim is the hint shown (games with hints on).
    const cfg = s.config as X01Config;
    let state = x01.init(cfg);
    for (const e of effectiveEvents(s.events as X01Event[])) {
      if (e.type === 'dart' && state.current === (s.seat ?? 0)) {
        push(e, () => {
          if (!cfg.hints) return null;
          const h = x01.hint(state);
          return h && h.kind !== 'score' ? h.route[0] ?? null : null;
        }, state.visit.darts.length);
      }
      state = x01.apply(state, e);
    }
  } else if (s.modeId === setupDrill.id) {
    const cfg = s.config as SetupDrillConfig;
    if (cfg.style !== 'board') return out;
    let state = setupDrill.init(cfg);
    for (const e of effectiveEvents(s.events as SetupEvent[])) {
      if (e.type === 'dart') push(e, () => setupDrill.plan(state)?.[0] ?? null, state.current ? 3 - state.current.dartsLeft : 0);
      state = setupDrill.apply(state, e);
    }
  } else if (s.modeId === oneTwentyOne.id) {
    let state = oneTwentyOne.init(s.config as OneTwentyOneConfig);
    for (const e of effectiveEvents(s.events as OneTwentyOneEvent[])) {
      if (e.type === 'dart' && state.current) push(e, () => oneTwentyOne.plan(state)?.[0] ?? null, DARTS_IN_VISIT - state.current!.dartsLeft);
      state = oneTwentyOne.apply(state, e);
    }
  } else if (s.modeId === finishDuel.id) {
    // Your darts only: the computer's are in the same list of events.
    let state = finishDuel.init(s.config as FinishDuelConfig);
    for (const e of effectiveEvents(s.events as FinishDuelEvent[])) {
      if (e.type === 'dart' && !e.bot && state.current?.player === 0) push(e, () => finishDuel.plan(state)?.[0] ?? null, DARTS_IN_VISIT - state.current.dartsLeft);
      state = finishDuel.apply(state, e);
    }
  } else if (s.modeId === scoring.id) {
    let state = scoring.init(s.config as ScoringConfig);
    for (const e of effectiveEvents(s.events as ScoringEvent[])) {
      if (e.type === 'dart' && !scoring.isFinished(state)) {
        const last = state.visits.at(-1);
        push(e, () => e.aim, !last || last.darts.length === 3 ? 0 : last.darts.length);
      }
      state = scoring.apply(state, e);
    }
  } else if (s.modeId === aroundTheClock.id) {
    const cfg = s.config as AroundTheClockConfig;
    let state = aroundTheClock.init(cfg);
    for (const e of effectiveEvents(s.events as AroundTheClockEvent[])) {
      if (e.type === 'dart' && state.target !== null) push(e, () => atcAim(state.target!, cfg.ring, cfg.jump), state.darts % 3);
      state = aroundTheClock.apply(state, e);
    }
  } else if (s.modeId === bobs27.id) {
    let state = bobs27.init(s.config as Bobs27Config);
    for (const e of effectiveEvents(s.events as Bobs27Event[])) {
      if (e.type === 'dart' && state.target !== null) push(e, () => bobsAim(state.target!), state.pending.length);
      state = bobs27.apply(state, e);
    }
  } else if (s.modeId === cricket.id) {
    const cfg = s.config as CricketConfig;
    let state = cricket.init(cfg);
    for (const e of effectiveEvents(s.events as CricketEvent[])) {
      if (e.type === 'dart' && state.winner === null && state.current === (s.seat ?? 0)) {
        const { aim, ...dart } = e;
        push(aim && (e.ownAim || meantFor(cfg, aim, e.hit)) ? { ...dart, aim } : dart, () => null, state.visitDarts.length);
      }
      state = cricket.apply(state, e);
    }
  }
  return out;
}

/** The darts of one session with a known aim, in order (for calibration and insights). */
export function aimedDartsOf(s: StoredSession): VisitDart[] {
  const out: VisitDart[] = [];
  for (const d of thrownDarts(s)) {
    const aim = d.aim ? parseSegment(d.aim) : null;
    const hit = parseSegment(d.hit);
    if (aim && hit) out.push({ aim, hit, dartInVisit: d.dartInVisit, ...(d.at ? { at: d.at } : {}) });
  }
  return out;
}

/** Fewer darts than this give a shaky fit; the app asks for more first. */
export const MIN_CALIBRATION_DARTS = 30;

/** Darts with a landing position needed before the elliptical fit (scatter + bias) replaces the circular one. */
export const MIN_POSITIONED_DARTS = 30;

export interface Calibration {
  /** 'positions': elliptical scatter and bias from dartboard taps; 'segments': circular σ from segments hit. */
  readonly source: 'positions' | 'segments';
  readonly darts: number;
  readonly positioned: number;
  readonly sigma: number;
  readonly spec: ThrowSpec | null;
}

/** The player's scatter from every dart logged at the board. */
export function calibrateSkill(sessions: readonly StoredSession[]): Calibration {
  const darts = aimedDarts(sessions);
  const withPos = darts.filter((d) => d.at).map((d) => ({ aim: d.aim, x: d.at!.x, y: d.at!.y }));
  const fit = fitScatter(withPos);
  if (fit.darts >= MIN_POSITIONED_DARTS) {
    const spec = { sx: fit.sx, sy: fit.sy, bx: fit.bx, by: fit.by };
    return { source: 'positions', darts: darts.length, positioned: fit.darts, sigma: Math.sqrt(spec.sx * spec.sy), spec };
  }
  const circ = fitThrowModel(darts);
  return { source: 'segments', darts: darts.length, positioned: fit.darts, sigma: circ.sigma, spec: null };
}
