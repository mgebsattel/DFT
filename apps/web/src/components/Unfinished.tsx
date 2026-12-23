/** Sessions you left in the middle, to carry on with (phase 39). The others stay in History. */
import { useMemo } from 'react';
import { openSessions } from '@dft/modes';
import { describeSession, sessionPath } from '../app/describe';
import { useSettings } from '../app/profile';
import { dayOf, useSessions } from '../app/progress';
import { navigate } from '../app/router';

function playedAt(ts: number): string {
  const d = new Date(ts), now = Date.now();
  const day = dayOf(ts) === dayOf(now) ? 'today' : d.toLocaleDateString('en', { weekday: 'long' });
  return `${day}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

export function Unfinished({ max }: { max: number }) {
  const rows = useSessions();
  const [settings, save] = useSettings();
  const open = useMemo(() => (rows && settings ? openSessions(rows, { now: Date.now(), hiddenAt: settings.unfinishedHiddenAt }).slice(0, max) : []), [rows, settings, max]);
  if (!open.length) return null;
  return (
    <section className="card unfinished" aria-label="Unfinished">
      <div className="plan-head">
        <h2>Unfinished</h2>
        <button type="button" className="ghost small" title="They stay in History" onClick={() => void save({ unfinishedHiddenAt: Date.now() })}>Hide</button>
      </div>
      <ul className="sessions">
        {open.map((s, i) => {
          const name = describeSession(s);
          return (
            <li key={s.id}>
              <div className="unfinished-text"><strong>{name}</strong><span className="muted small">Last played {playedAt(s.updatedAt)}</span></div>
              <button type="button" className={i ? '' : 'primary'} aria-label={`Resume: ${name}`} onClick={() => navigate(sessionPath(s.modeId, s.id))}>Resume</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
