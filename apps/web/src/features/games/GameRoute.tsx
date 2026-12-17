import { useEffect, useState } from 'react';
import { useRepos } from '../../app/repos';
import { GameScreen } from './Games';

/** Opens a stored game with the right screen for its mode. */
export function GameRoute({ id }: { id: string }) {
  const { sessions } = useRepos();
  const [modeId, setModeId] = useState<string | null | undefined>(undefined);
  useEffect(() => { void sessions.get(id).then((s) => setModeId(s?.modeId ?? null)); }, [id, sessions]);
  if (modeId === undefined) return <div className="page"><p className="muted">Loading…</p></div>;
  if (modeId === null) return <div className="page"><p>This game doesn't exist anymore.</p></div>;
  return <GameScreen id={id} modeId={modeId} />;
}
