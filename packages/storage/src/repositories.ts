/**
 * Storage interfaces. Features depend only on these; the implementation (memory, IndexedDB,
 * later a sync backend) is chosen at app start-up.
 */

/** A stored session: mode + config + event log. State is always rebuilt by replaying events. */
export interface SessionRecord<Config = unknown, Event = unknown, Summary = unknown> {
  readonly id: string;
  readonly modeId: string;
  readonly config: Config;
  readonly events: readonly Event[];
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly finished: boolean;
  /** Cached summary for history lists, so they don't need to replay every session. */
  readonly summary: Summary | null;
  /** The profile that owns the session (phase 7). Missing on sessions saved before profiles: the first profile. */
  readonly profileId?: string;
  /**
   * View only, never stored: which player of a multi-player game is the profile looking at it (X01 between
   * profiles). Set by `scopeToProfile`; 0 when absent.
   */
  readonly seat?: number;
}

export interface SessionQuery {
  readonly modeId?: string;
  readonly limit?: number;
}

export interface SessionRepository {
  save(session: SessionRecord): Promise<void>;
  get(id: string): Promise<SessionRecord | undefined>;
  /** Newest first (by creation time). */
  list(query?: SessionQuery): Promise<SessionRecord[]>;
  remove(id: string): Promise<void>;
}

export interface Settings {
  readonly favouriteDoubles: readonly number[];
  /** The player's criterion weights (overrides of the standard profile); null = standard. */
  readonly strategyWeights: Readonly<Record<string, number>> | null;
  readonly outRule: 'double' | 'master' | 'straight';
  readonly showPlan: boolean;
  /** Last drill setup, so the setup screen opens where the player left it. */
  readonly lastDrillConfig: unknown;
  /** 'standard': chart-like heuristic strategy. 'skill': rank by P(checkout) for the player's scatter (phase 4). */
  readonly engine: 'standard' | 'skill';
  /** The player's scatter in mm (from a skill level or fitted to their darts). */
  readonly throwSigma: number;
  /** Elliptical scatter with bias fitted from dartboard positions (phase 6); null = circular throwSigma. */
  readonly throwSpec: { readonly sx: number; readonly sy: number; readonly bx: number; readonly by: number } | null;
  /** Dart entry: number pad, dartboard (records landing positions) or an automatic camera scorer (phase 29). */
  readonly dartInput: 'pad' | 'board' | 'camera';
  /** The camera scorer to connect to (phase 29): the simulated one, or a WebSocket address on your network. */
  readonly scorer?: { readonly source: 'simulated' | 'network'; readonly url?: string };
  /**
   * Board input: the first tap zooms in, the second sets the exact spot (phase 8). 'auto' (or absent) = on for
   * touch screens, off with a mouse.
   */
  readonly boardZoom?: 'auto' | 'on' | 'off';
  /** Board input while picking an aim (simulated trainer, own aim in games): zoom-to-tap too. Absent = off. */
  readonly aimZoom?: boolean;
  /** X01 only: enter single darts or a visit's total (phase 8). Absent = darts. */
  readonly x01Entry?: 'darts' | 'total';
  /** Where throwSigma came from: a level id ('club', …) or 'calibrated'. */
  readonly skillSource: string;
  /** Weekly goals (phase 13), e.g. { kind: 'days', target: 4 }. Absent = the default goals. */
  readonly goals?: readonly { readonly kind: string; readonly target: number }[];
  /** Your measured doubles (phase 15): hit rate ÷ what your scatter predicts, per double (1–20, 25 = bull). Kept up to date from your darts. */
  readonly doubleRatios?: Readonly<Record<number, number>> | null;
  /** Use them for routes; absent = yes. */
  readonly useMyDoubles?: boolean;
  /** What you last chose on each set-up page, by mode id (phase 39); the checkout trainer's is `lastDrillConfig`. */
  readonly lastSetups?: Readonly<Record<string, unknown>>;
  /** Unfinished sessions not played since then are no longer offered on Home and Play (phase 39). */
  readonly unfinishedHiddenAt?: number;
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  favouriteDoubles: Object.freeze([]),
  strategyWeights: null,
  outRule: 'double',
  showPlan: true,
  lastDrillConfig: null,
  engine: 'standard',
  throwSigma: 17,
  throwSpec: null,
  dartInput: 'pad',
  skillSource: 'club',
});

export interface SettingsRepository {
  load(): Promise<Settings>;
  /** Replaces all settings (imports). To change some of them use `update`, which can't undo another change. */
  save(settings: Settings): Promise<void>;
  /** Changes only the given fields, on top of what is stored at that moment (phase 31). */
  update(patch: Partial<Settings>): Promise<Settings>;
  /** Calls `listener` with the new settings after every save or update; returns the unsubscribe. */
  subscribe(listener: (settings: Settings) => void): () => void;
}

/** The listeners of one settings store (shared by the implementations). */
export class SettingsListeners {
  private readonly listeners = new Set<(s: Settings) => void>();
  readonly subscribe = (l: (s: Settings) => void): (() => void) => {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  };
  notify(s: Settings): void {
    for (const l of [...this.listeners]) l(s);
  }
}

/** A player on this device with their own sessions, settings and stats (phase 7). */
export interface Profile {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
}

/** The first profile. Sessions and settings from before profiles belong to it; it can't be removed. */
export const DEFAULT_PROFILE_ID = 'default';
export const DEFAULT_PROFILE_NAME = 'Me';

export interface ProfileRepository {
  /** All profiles, the first profile first, then by creation. */
  list(): Promise<Profile[]>;
  create(name: string, id?: string): Promise<Profile>;
  rename(id: string, name: string): Promise<void>;
  /** Removes the profile with its own sessions and settings (games it only joined stay with their owner). */
  remove(id: string): Promise<void>;
  active(): Promise<string>;
  setActive(id: string): Promise<void>;
  /** The settings store of a profile (the first profile's is `Repositories.settings`). */
  settingsFor(id: string): SettingsRepository;
}

export interface Repositories {
  readonly sessions: SessionRepository;
  /** The first profile's settings; use `scopeToProfile` for the active profile's. */
  readonly settings: SettingsRepository;
  readonly profiles: ProfileRepository;
}

export function newSessionId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
