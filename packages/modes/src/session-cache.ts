/**
 * Session cache (phase 18): what a session's events say, worked out once per version of the session.
 *
 * Analyses replay every session each time they run. Replays are cheap; recovering each dart's aim and rating X01 aim
 * choices against the leg engine are not. This keeps those per-session results in memory, keyed by
 * session id, last change, seat (a shared X01 game gives each profile its own darts), event count, the last event,
 * and `SESSION_CACHE_VERSION`. Sessions without an id or `updatedAt` are never cached.
 *
 * In memory only: nothing is stored on the device or in exports. In the browser the main thread and the Insights
 * worker each keep their own.
 */
import type { StoredSession } from './calibration';

/** Bump when what a session's darts or aim ratings mean changes, so old entries are not reused. */
export const SESSION_CACHE_VERSION = 1;
const LIMIT = 20_000;

const store = new Map<string, unknown>();
let hits = 0, misses = 0;

function keyOf(s: StoredSession, kind: string): string | null {
  const { id, updatedAt } = s as { id?: unknown; updatedAt?: unknown };
  if (typeof id !== 'string' || typeof updatedAt !== 'number') return null;
  const last = s.events.length ? JSON.stringify(s.events[s.events.length - 1]) : '';
  return `${SESSION_CACHE_VERSION}|${kind}|${id}|${updatedAt}|${s.seat ?? 0}|${s.events.length}|${last}`;
}

/** The value `compute` gives for this session, from the cache when the same version of it was seen before. Frozen. */
export function cachedForSession<T>(s: StoredSession, kind: string, compute: () => T): T {
  const key = keyOf(s, kind);
  if (key === null) return compute();
  if (store.has(key)) {
    hits++;
    // Most recently used last, so the oldest entries go first when the cache is full.
    const v = store.get(key) as T;
    store.delete(key);
    store.set(key, v);
    return v;
  }
  misses++;
  const v = compute();
  if (Array.isArray(v) || (v && typeof v === 'object')) Object.freeze(v);
  store.set(key, v);
  if (store.size > LIMIT) store.delete(store.keys().next().value!);
  return v;
}

export function clearSessionCache(): void {
  store.clear();
  hits = 0;
  misses = 0;
}

/** Hits and misses since the cache was last cleared, and its size (for tests and checks). */
export function sessionCacheStats(): { hits: number; misses: number; size: number } {
  return { hits, misses, size: store.size };
}
