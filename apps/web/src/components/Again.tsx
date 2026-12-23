/** At the end of a session: the same again with one tap, or the set-up page (phase 39). */
import { useRef } from 'react';
import { finishDuel } from '@dft/modes';
import { modePath } from '../app/describe';
import { startRematch } from '../app/practice';
import { useRepos } from '../app/repos';
import { navigate } from '../app/router';

export function Again({ session }: { session: { readonly modeId: string; readonly config: unknown } }) {
  const repos = useRepos();
  const busy = useRef(false); // a double tap must not start two sessions
  const drill = session.modeId === 'checkout-drill' || session.modeId === 'setup-drill';
  const opponents = session.modeId === finishDuel.id || ((session.config as { players?: readonly string[] }).players?.length ?? 0) > 1;
  const start = () => {
    if (busy.current) return;
    busy.current = true;
    startRematch(repos, session).catch((e: unknown) => { busy.current = false; console.error('Starting again failed', e); }); // a failed save: SaveNotice says so and can try again
  };
  return (
    <>
      <button type="button" className="primary" onClick={start}>{drill ? 'Train again' : opponents ? 'Rematch' : 'Play again'}</button>
      <button type="button" onClick={() => navigate(modePath(session.modeId))}>New set-up</button>
    </>
  );
}
