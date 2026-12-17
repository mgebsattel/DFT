/**
 * Every game or training mode is a pure reducer over serialisable events.
 * A session is stored as `config + events`; state is always derived by replaying them,
 * which gives every mode undo, history and statistics for free.
 */

/** Events every mode understands. Modes add their own on top. */
export type CommonEvent = { readonly type: 'undo' };

export interface ModeSummary {
  readonly rounds: number;
  readonly successes: number;
  /** 0–1, or null before the first round. */
  readonly successRate: number | null;
  readonly [key: string]: unknown;
}

export interface GameMode<Config, State, Event extends { type: string }> {
  readonly id: string;
  readonly name: string;
  init(config: Config): State;
  /** Pure and deterministic: same state + event → same new state. Never sees 'undo' (see `replay`). */
  apply(state: State, event: Exclude<Event, CommonEvent>): State;
  isFinished(state: State): boolean;
  summary(state: State): ModeSummary;
}

/**
 * Rebuild state from a session's events. 'undo' removes the latest event that hasn't been
 * undone yet, so undo works the same way in every mode.
 */
export function replay<C, S, E extends { type: string }>(mode: GameMode<C, S, E>, config: C, events: readonly (E | CommonEvent)[]): S {
  return effectiveEvents(events).reduce((s, e) => mode.apply(s, e as Exclude<E, CommonEvent>), mode.init(config));
}

/** The events that remain after applying undos. */
export function effectiveEvents<E extends { type: string }>(events: readonly (E | CommonEvent)[]): E[] {
  const kept: E[] = [];
  for (const e of events) {
    if (e.type === 'undo') kept.pop();
    else kept.push(e as E);
  }
  return kept;
}

export interface ModeInfo {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly status: 'available' | 'planned';
  /** Roadmap phase in which the mode arrives. */
  readonly phase: number;
}
