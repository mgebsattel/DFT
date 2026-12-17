/**
 * Your aims in X01, priced (phase 8): for every dart you entered with an aim, what that aim costs in expected
 * visits to finish the leg compared with the best aim for your scatter (leg engine). 0 = you chose the best.
 * Only darts with a stored aim count (the suggestion you kept, or an aim you set yourself); computer darts and
 * visits entered as a total have no aim.
 */
import { cachedForSession } from '../session-cache';
import { LEG_MAX_SCORE, canFinish, label, legSolver, parseSegment, type ThrowModel } from '@dft/core';
import { effectiveEvents } from '../game-mode';
import type { StoredSession } from '../calibration';
import { x01, type X01Config, type X01Event } from '../x01/x01';

export type ChoicePhase = 'scoring' | 'setup' | 'checkout';

export interface AimChoice {
  readonly leg: number;
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly visitStart: number;
  readonly aim: string;
  readonly best: string;
  /** Expected visits lost against the best aim (≥ 0). */
  readonly lost: number;
  /** You set the aim yourself (not the suggestion). */
  readonly own: boolean;
  /** Above 170: scoring; a finish possible with the darts left: checkout; otherwise setting one up. */
  readonly phase: ChoicePhase;
}

/** Below this an aim counts as the best one (rounding in the leg engine). */
const SAME = 0.005;

/** Cached per session and throw model (phase 18). */
export function x01Choices(s: StoredSession, model: ThrowModel): readonly AimChoice[] {
  return cachedForSession(s, `choices:${model.id}`, () => x01ChoicesOf(s, model));
}

function x01ChoicesOf(s: StoredSession, model: ThrowModel): AimChoice[] {
  if (s.modeId !== x01.id) return [];
  const cfg = s.config as X01Config;
  const seat = s.seat ?? 0;
  const solver = legSolver(model, cfg.outRule);
  const out: AimChoice[] = [];
  let state = x01.init(cfg);
  for (const e of effectiveEvents(s.events as X01Event[])) {
    if (e.type === 'dart' && e.aim && !e.bot && state.winner === null && state.current === seat) {
      const p = state.players[state.current]!;
      const aim = parseSegment(e.aim);
      const visitStart = state.visit.start;
      if (aim && p.opened && visitStart <= LEG_MAX_SCORE) {
        const dartsLeft = 3 - state.visit.darts.length;
        const best = solver.ranked(p.remaining, dartsLeft, visitStart)[0]!;
        const value = solver.followValue([aim], p.remaining, dartsLeft, visitStart);
        const lost = Math.max(0, value - best.visits);
        out.push({
          leg: state.leg, remaining: p.remaining, dartsLeft, visitStart,
          aim: label(aim), best: label(best.aim), lost: lost < SAME ? 0 : lost, own: !!e.ownAim,
          phase: p.remaining > 170 ? 'scoring' : canFinish(p.remaining, dartsLeft, cfg.outRule) ? 'checkout' : 'setup',
        });
      }
    }
    state = x01.apply(state, e);
  }
  return out;
}

export interface PhaseChoices { readonly darts: number; readonly differed: number; readonly lost: number }

export interface ChoiceSummary {
  readonly darts: number;
  /** Darts where you set the aim yourself. */
  readonly own: number;
  /** Darts aimed somewhere other than the best aim (costing more than rounding). */
  readonly differed: number;
  /** Expected visits lost in total. */
  readonly lost: number;
  /** Legs the darts came from (for "per leg"). */
  readonly legs: number;
  readonly byPhase: Readonly<Record<ChoicePhase, PhaseChoices>>;
  /** Costliest choices first (up to 8). */
  readonly worst: readonly AimChoice[];
}

export function summariseChoices(cs: readonly AimChoice[], legs = new Set(cs.map((c) => c.leg)).size): ChoiceSummary {
  const phase = (p: ChoicePhase): PhaseChoices => {
    const xs = cs.filter((c) => c.phase === p);
    return { darts: xs.length, differed: xs.filter((c) => c.lost > 0).length, lost: xs.reduce((n, c) => n + c.lost, 0) };
  };
  return {
    darts: cs.length,
    own: cs.filter((c) => c.own).length,
    differed: cs.filter((c) => c.lost > 0).length,
    lost: cs.reduce((n, c) => n + c.lost, 0),
    legs,
    byPhase: { scoring: phase('scoring'), setup: phase('setup'), checkout: phase('checkout') },
    worst: cs.filter((c) => c.lost > 0).sort((a, b) => b.lost - a.lost).slice(0, 8),
  };
}
