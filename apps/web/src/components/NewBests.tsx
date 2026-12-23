import { useMemo } from 'react';
import { newBests, type DatedSession } from '@dft/modes';
import { useSessions } from '../app/progress';

/** Small values (marks per round) with two decimals, so a new best doesn't read "2.3 (was 2.3)". */
export const fmtBest = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(v < 10 ? 2 : 1));

/** "New best" on a summary, when this session beats every earlier one of its kind (phase 13). */
export function NewBests({ session }: { session: DatedSession }) {
  const rows = useSessions();
  const bests = useMemo(() => {
    if (!rows) return [];
    // The list may be a save behind the screen: use the session as shown.
    const all = [...rows.filter((r) => r.id !== session.id), { ...session, finished: true }];
    return newBests(all, session.id);
  }, [rows, session]);
  if (!bests.length) return null;
  return (
    <div className="new-best" role="status" aria-label="New best">
      <strong>New best!</strong>
      <ul>
        {bests.map((b) => <li key={b.key}>{b.label}: <strong>{fmtBest(b.value)}</strong> <span className="muted small">(was {fmtBest(b.previous)})</span></li>)}
      </ul>
    </div>
  );
}
