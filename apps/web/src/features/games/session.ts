import { useEffect, useMemo, useState } from 'react';
import { replay, type CommonEvent, type GameMode } from '@dft/modes';
import { newSessionId, type Repositories, type SessionRecord } from '@dft/storage';
import { useRepos } from '../../app/repos';
import { navigate } from '../../app/router';

/** Create, save and open a session of any mode. */
export async function startGame<C, S, E extends { type: string }>(repos: Repositories, mode: GameMode<C, S, E>, config: C): Promise<string> {
  const now = Date.now();
  const id = newSessionId();
  await repos.sessions.save({ id, modeId: mode.id, config, events: [], createdAt: now, updatedAt: now, finished: false, summary: mode.summary(mode.init(config)) });
  navigate(`game/${id}`);
  return id;
}

/** Load a session, replay it, and append events (with undo) as the player plays. */
export function useGame<C, S, E extends { type: string }>(id: string, mode: GameMode<C, S, E>) {
  const { sessions } = useRepos();
  const [session, setSession] = useState<SessionRecord<C, E | CommonEvent> | null | undefined>(undefined);
  useEffect(() => { void sessions.get(id).then((s) => setSession((s as SessionRecord<C, E | CommonEvent> | undefined) ?? null)); }, [id, sessions]);
  const state = useMemo(() => (session ? replay(mode, session.config, session.events) : null), [session, mode]);
  function dispatch(...added: (E | CommonEvent)[]) {
    const s = session!;
    const events = [...s.events, ...added];
    const next = replay(mode, s.config, events);
    const updated = { ...s, events, updatedAt: Date.now(), finished: mode.isFinished(next), summary: mode.summary(next) };
    setSession(updated);
    sessions.save(updated as SessionRecord).catch(() => {}); // SaveNotice says so and can try again
  }
  const canUndo = !!session && session.events.length > 0;
  return { session, state, dispatch, canUndo, events: session?.events ?? [] };
}
