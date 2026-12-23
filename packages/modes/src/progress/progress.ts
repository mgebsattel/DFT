/**
 * Goals, streaks and personal bests (phase 13). Everything is derived from your sessions, so it survives undo,
 * deleting a session, imports and restores. Days are local-date keys (YYYY-MM-DD) from a `dayOf` the app passes in.
 */
import { gaussianModel, type ThrowModel } from '@dft/core';
import { effectiveEvents, replay } from '../game-mode';
import { thrownDarts, type StoredSession } from '../calibration';
import { doublesReport } from '../analysis/doubles';
import { scoring, scoringSummary, type ScoringConfig, type ScoringEvent } from '../training/scoring';
import { finishDuel, type FinishDuelConfig, type FinishDuelEvent } from '../training/finish-duel';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneEvent } from '../training/one-twenty-one';
import { bobs27, type Bobs27Config, type Bobs27Event } from '../training/bobs-27';
import { aroundTheClock, atcBullsNeeded, type AroundTheClockConfig, type AroundTheClockEvent } from '../training/around-the-clock';
import { cricket, marksPerRound, type CricketConfig, type CricketEvent } from '../training/cricket';
import { x01Stats } from '../x01/stats';
import type { X01Config } from '../x01/x01';

export interface DatedSession extends StoredSession {
  readonly id: string;
  readonly createdAt: number;
  readonly updatedAt?: number;
  readonly finished?: boolean;
}

// ── Days ────────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => fromUtc(toUtc(day) + n * DAY);

/** Monday of the week of `day`. */
export function weekStart(day: string): string {
  const dow = (new Date(toUtc(day)).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(day, -dow);
}

const played = (s: StoredSession) => effectiveEvents(s.events as { type: string; bot?: boolean }[]).some((e) => !e.bot);

/** Days you trained: a session with at least one dart or answer of yours (undo doesn't count) was started or played on it. */
export function trainingDays(sessions: readonly DatedSession[], dayOf: (ts: number) => string): Set<string> {
  const days = new Set<string>();
  for (const s of sessions) {
    if (!played(s)) continue;
    days.add(dayOf(s.createdAt));
    if (s.updatedAt !== undefined) days.add(dayOf(s.updatedAt));
  }
  return new Set([...days].sort());
}

export interface Streak {
  /** Days in a row up to today, or up to yesterday while today isn't trained yet. */
  readonly current: number;
  readonly longest: number;
  readonly trainedToday: boolean;
}

export function streak(days: ReadonlySet<string>, today: string): Streak {
  const trainedToday = days.has(today);
  let current = 0;
  for (let d = trainedToday ? today : addDays(today, -1); days.has(d); d = addDays(d, -1)) current++;
  let longest = 0, run = 0, prev: string | null = null;
  for (const d of [...days].sort()) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  return { current, longest, trainedToday };
}

// ── Weekly goals ────────────────────────────────────────────────────────────

export type Goal =
  | { readonly kind: 'days'; readonly target: number }
  /** Three-dart average in the scoring trainer. */
  | { readonly kind: 'scoring'; readonly target: number }
  /** Share of darts at doubles that hit, 0–1. */
  | { readonly kind: 'doubles'; readonly target: number };

export type GoalKind = Goal['kind'];
export const DEFAULT_GOALS: readonly Goal[] = Object.freeze([{ kind: 'days', target: 4 }]);
/** Target of a newly added goal. */
export const GOAL_DEFAULTS: Readonly<Record<GoalKind, number>> = { days: 4, scoring: 60, doubles: 0.25 };
export const GOAL_NAMES: Readonly<Record<GoalKind, string>> = { days: 'Training days', scoring: 'Scoring average', doubles: 'Doubles hit rate' };
/** Darts before a scoring or doubles goal shows a value. */
export const MIN_GOAL_DARTS = 30;
/** Full visits a scoring session needs to count for the goal (and the plan's "beat your average"). */
export const MIN_SCORING_VISITS = 3;

export interface GoalProgress {
  readonly goal: Goal;
  readonly label: string;
  /** This week's value; null while there isn't enough to judge. */
  readonly value: number | null;
  readonly target: number;
  /** 0–1 of the way. */
  readonly fraction: number;
  readonly done: boolean;
  /** "2 of 4 days", "48.2 (30 darts)", "not enough darts yet". */
  readonly detail: string;
}

export function goalLabel(g: Goal): string {
  switch (g.kind) {
    case 'days': return `Train on ${g.target} day${g.target === 1 ? '' : 's'}`;
    case 'scoring': return `Scoring average ${g.target}+`;
    case 'doubles': return `Doubles ${Math.round(g.target * 100)}%+`;
  }
}

export function goalProgress(goal: Goal, sessions: readonly DatedSession[], o: { today: string; dayOf: (ts: number) => string; model?: ThrowModel }): GoalProgress {
  const from = weekStart(o.today);
  const thisWeek = sessions.filter((s) => { const d = o.dayOf(s.updatedAt ?? s.createdAt); return d >= from && d <= o.today; });
  const label = goalLabel(goal);
  const make = (value: number | null, detail: string): GoalProgress => {
    const fraction = value === null ? 0 : Math.max(0, Math.min(1, value / goal.target));
    return { goal, label, value, target: goal.target, fraction, done: value !== null && value >= goal.target, detail };
  };
  if (goal.kind === 'days') {
    const days = [...trainingDays(sessions, o.dayOf)].filter((d) => d >= from && d <= o.today).length;
    return make(days, `${days} of ${goal.target} days`);
  }
  if (goal.kind === 'scoring') {
    const sums = thisWeek.filter((s) => s.modeId === scoring.id)
      .map((s) => scoringSummary(replay(scoring, s.config as ScoringConfig, s.events as ScoringEvent[])))
      .filter((x) => x.rounds >= MIN_SCORING_VISITS);
    const darts = sums.reduce((n, x) => n + x.darts, 0);
    if (darts < MIN_GOAL_DARTS) return make(null, darts ? `${darts} of ${MIN_GOAL_DARTS} darts so far` : 'no scoring trainer yet this week');
    const avg = (sums.reduce((n, x) => n + x.points, 0) / darts) * 3;
    return make(avg, `${avg.toFixed(1)} from ${darts} darts`);
  }
  const r = doublesReport(thisWeek, o.model ?? gaussianModel(17));
  if (r.darts < MIN_GOAL_DARTS) return make(null, r.darts ? `${r.darts} of ${MIN_GOAL_DARTS} darts at doubles so far` : 'no darts at doubles yet this week');
  return make(r.rate, `${Math.round(r.rate! * 100)}% of ${r.darts} darts`);
}

// ── Personal bests ──────────────────────────────────────────────────────────

/** Visits a scoring session needs for its average to count as a best. */
export const MIN_BEST_VISITS = 10;

export interface PersonalBest {
  /** What is compared: only sessions with the same key. */
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly better: 'higher' | 'lower';
  readonly sessionId: string;
  readonly at: number;
}

export interface NewBest extends PersonalBest {
  /** The best before this session. */
  readonly previous: number;
}

type Metric = Omit<PersonalBest, 'sessionId' | 'at'>;

const ATC_NAME = { any: 'any segment', double: 'doubles', treble: 'trebles' } as const;

/** What one finished session can set a best in. */
export function sessionMetrics(s: DatedSession): Metric[] {
  if (s.finished === false) return [];
  const out: Metric[] = [];
  if (s.modeId === scoring.id) {
    const x = scoringSummary(replay(scoring, s.config as ScoringConfig, s.events as ScoringEvent[]));
    if (x.rounds >= MIN_BEST_VISITS && x.average !== null) out.push({ key: 'scoring-average', label: `Scoring trainer: average (${MIN_BEST_VISITS}+ visits)`, value: x.average, better: 'higher' });
    if (x.highest !== null) out.push({ key: 'scoring-visit', label: 'Scoring trainer: best visit', value: x.highest, better: 'higher' });
  } else if (s.modeId === oneTwentyOne.id) {
    const h = oneTwentyOne.summary(replay(oneTwentyOne, s.config as OneTwentyOneConfig, s.events as OneTwentyOneEvent[])).highest as number | null;
    if (h !== null) out.push({ key: '121', label: '121: highest checkout', value: h, better: 'higher' });
  } else if (s.modeId === finishDuel.id) {
    const h = finishDuel.summary(replay(finishDuel, s.config as FinishDuelConfig, s.events as FinishDuelEvent[])).highest as number | null;
    if (h !== null) out.push({ key: 'duel', label: 'Finish duel: highest checkout', value: h, better: 'higher' });
  } else if (s.modeId === bobs27.id) {
    const st = replay(bobs27, s.config as Bobs27Config, s.events as Bobs27Event[]);
    if (bobs27.isFinished(st)) out.push({ key: 'bobs-27', label: "Bob's 27: score", value: st.score, better: 'higher' });
  } else if (s.modeId === aroundTheClock.id) {
    const c = s.config as AroundTheClockConfig;
    const st = replay(aroundTheClock, c, s.events as AroundTheClockEvent[]);
    // Full rounds only, like with like: a plan round on two doubles isn't comparable.
    if (!c.targets && aroundTheClock.isFinished(st)) {
      const jump = c.ring === 'any' && c.jump && c.jump !== 'step' ? c.jump : null;
      const bulls = c.includeBull ? atcBullsNeeded(c) : 0;
      const key = `atc:${c.ring}${jump ? `:${jump}` : ''}${bulls ? `:bull${bulls > 1 ? bulls : ''}` : ''}`;
      const what = [jump ? `jump by ${jump}` : ATC_NAME[c.ring], bulls === 1 ? 'bull' : bulls > 1 ? `${bulls} bulls` : null].filter(Boolean).join(', ');
      out.push({ key, label: `Around the Clock (${what}): fewest darts`, value: st.darts, better: 'lower' });
    }
  } else if (s.modeId === cricket.id) {
    const st = replay(cricket, s.config as CricketConfig, s.events as CricketEvent[]);
    const me = st.players[s.seat ?? 0];
    if (me && cricket.isFinished(st)) {
      const marks = marksPerRound(me);
      if (st.players.length === 1) out.push({ key: 'cricket:alone', label: 'Cricket alone: fewest darts', value: me.darts, better: 'lower' });
      else if (marks !== null) out.push({ key: 'cricket:marks', label: 'Cricket: marks per round', value: Math.round(marks * 100) / 100, better: 'higher' });
    }
  } else if (s.modeId === 'x01') {
    const c = s.config as X01Config;
    const x = x01Stats([{ config: c, events: s.events, ...(s.seat !== undefined ? { seat: s.seat } : {}) }]);
    if (x.legsPlayed > 0 && x.threeDartAverage !== null) out.push({ key: `x01:${c.startScore}:average`, label: `X01 ${c.startScore}: 3-dart average`, value: x.threeDartAverage, better: 'higher' });
    if (x.highestCheckout !== null) out.push({ key: `x01:${c.startScore}:checkout`, label: `X01 ${c.startScore}: highest checkout`, value: x.highestCheckout, better: 'higher' });
  }
  return out;
}

const beats = (m: { value: number; better: 'higher' | 'lower' }, v: number) => (m.better === 'higher' ? m.value > v : m.value < v);

/** Your best of every kind, in a stable order. */
export function personalBests(sessions: readonly DatedSession[]): PersonalBest[] {
  const best = new Map<string, PersonalBest>();
  for (const s of [...sessions].sort((a, b) => a.createdAt - b.createdAt)) {
    for (const m of sessionMetrics(s)) {
      const cur = best.get(m.key);
      if (!cur || beats(m, cur.value)) best.set(m.key, { ...m, sessionId: s.id, at: s.createdAt });
    }
  }
  return [...best.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The bests `id` set: better than every earlier session of the same kind (a first session isn't news). */
export function newBests(sessions: readonly DatedSession[], id: string): NewBest[] {
  const s = sessions.find((x) => x.id === id);
  if (!s) return [];
  const earlier = sessions.filter((x) => x.id !== id && x.createdAt <= s.createdAt);
  const before = new Map<string, Metric>();
  for (const e of earlier) {
    for (const m of sessionMetrics(e)) {
      const cur = before.get(m.key);
      if (!cur || beats(m, cur.value)) before.set(m.key, m);
    }
  }
  return sessionMetrics(s).flatMap((m) => {
    const prev = before.get(m.key);
    return prev && beats(m, prev.value) ? [{ ...m, sessionId: s.id, at: s.createdAt, previous: prev.value }] : [];
  });
}
