/**
 * Can this app read a session (phase 31)? Used before importing: one session a mode can't replay would break every
 * page that goes through all sessions. Checks the config by starting the mode with it, and the shape of the events,
 * without replaying them (grading drill rounds is slow for thousands of sessions).
 */
import type { StoredSession } from './calibration';
import { checkoutDrill } from './checkout-drill/checkout-drill';
import type { GameMode } from './game-mode';
import { setupDrill } from './setup-drill/setup-drill';
import { aroundTheClock } from './training/around-the-clock';
import { bobs27 } from './training/bobs-27';
import { cricket } from './training/cricket';
import { finishDuel } from './training/finish-duel';
import { oneTwentyOne } from './training/one-twenty-one';
import { scoring } from './training/scoring';
import { x01 } from './x01/x01';

type AnyMode = Pick<GameMode<any, any, any>, 'id' | 'init' | 'summary'>;
const MODES = new Map<string, AnyMode>(
  ([checkoutDrill, setupDrill, x01, oneTwentyOne, finishDuel, scoring, aroundTheClock, bobs27, cricket] as AnyMode[]).map((m) => [m.id, m]),
);

const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');

function readableEvent(modeId: string, e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const { type, hit, aim, at, route, aims } = e as Record<string, unknown>;
  if (type === 'dart') {
    const p = at as { x?: unknown; y?: unknown } | null | undefined;
    return typeof hit === 'string' && (aim === undefined || typeof aim === 'string')
      && (p === undefined || (!!p && Number.isFinite(p.x) && Number.isFinite(p.y)));
  }
  if (type === 'answer') return strings(modeId === setupDrill.id ? aims : route);
  return typeof type === 'string';
}

/** False for a session its mode can't read. Modes this version doesn't know are fine: they are skipped everywhere. */
export function isReadableSession(s: StoredSession): boolean {
  const mode = MODES.get(s.modeId);
  if (!mode) return true;
  try {
    mode.summary(mode.init(s.config));
    return s.events.every((e) => readableEvent(s.modeId, e));
  } catch {
    return false;
  }
}
