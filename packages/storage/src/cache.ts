/**
 * Sessions kept in memory (phase 32): the store is read once, then every save and delete made through these
 * repositories is applied to the loaded list. Rows are shared between callers: treat them as read-only.
 */
import type { Repositories, SessionRecord } from './repositories';

export interface CachedRepositories extends Repositories {
  /** Forget the loaded sessions, so the next list reads the store (something else may have changed it). */
  refresh(): void;
}

const newestFirst = (a: SessionRecord, b: SessionRecord) => b.createdAt - a.createdAt;

export function cacheSessions(inner: Repositories): CachedRepositories {
  let rows: Promise<readonly SessionRecord[]> | null = null;
  const refresh = () => { rows = null; };
  const keep = (p: Promise<readonly SessionRecord[]>) => {
    rows = p;
    p.catch(() => { if (rows === p) rows = null; }); // a failed load is tried again next time
    return p;
  };
  // Applied after the load in progress, if any: that may have read the store before or after this change.
  const change = (id: string, s?: SessionRecord) => {
    if (!rows) return;
    void keep(rows.then((list) => {
      const rest = list.filter((r) => r.id !== id);
      return s ? [...rest, s].sort(newestFirst) : rest;
    })).catch(() => {});
  };
  return {
    settings: inner.settings,
    sessions: {
      async save(s) { await inner.sessions.save(s); change(s.id, s); },
      get: (id) => inner.sessions.get(id),
      async list(q = {}) {
        const all = await (rows ?? keep(inner.sessions.list()));
        const some = q.modeId ? all.filter((r) => r.modeId === q.modeId) : all;
        return some.slice(0, q.limit || undefined);
      },
      async remove(id) { await inner.sessions.remove(id); change(id); },
    },
    profiles: {
      list: () => inner.profiles.list(),
      create: (name, id) => inner.profiles.create(name, id),
      rename: (id, name) => inner.profiles.rename(id, name),
      // Deletes and hands over sessions in the store itself.
      async remove(id) { try { await inner.profiles.remove(id); } finally { refresh(); } },
      active: () => inner.profiles.active(),
      setActive: (id) => inner.profiles.setActive(id),
      settingsFor: (id) => inner.profiles.settingsFor(id),
    },
    refresh,
  };
}
