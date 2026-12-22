import { useEffect, useState } from 'react';
import { protectStorage, sinceText, useBackup, type BackupOutcome } from '../app/backup';

const DONE: Record<BackupOutcome, string | null> = {
  shared: 'Backup saved.',
  downloaded: 'Backup downloaded.',
  cancelled: 'Not saved: the share sheet was closed.',
};

/** Reminder on the Play page when a backup is due. */
export function BackupReminder() {
  const b = useBackup();
  const [msg, setMsg] = useState<string | null>(null);
  if (msg) return <p className="muted small" role="status">{msg}</p>;
  if (!b.status?.due) return null;
  const n = b.status.changed;
  return (
    <section className="card backup-reminder" aria-label="Backup reminder">
      <p>
        <strong>Back up your stats.</strong> {n} session{n === 1 ? '' : 's'} {b.status.lastAt === null ? 'and no backup yet' : `since your last backup (${sinceText(b.status.lastAt)})`}.
        Your stats live only on this device.
      </p>
      <div className="row">
        <button className="primary" disabled={b.busy} onClick={() => void b.backUpNow().then((o) => o !== 'cancelled' && setMsg(DONE[o]))}>Back up now</button>
        <button className="ghost" onClick={b.later}>Later</button>
      </div>
    </section>
  );
}

const EVERY: [number, string][] = [[3, 'Every 3 days'], [7, 'Every week'], [14, 'Every 2 weeks'], [0, 'Never']];

/** Backup section on the History page. `sessions`: the list shown there, so the file follows imports and deletes. */
export function BackupSection({ sessions }: { sessions: unknown }) {
  const b = useBackup({ always: true, data: sessions });
  const [msg, setMsg] = useState<string | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  useEffect(() => { void protectStorage().then(setKept); }, []);
  const changed = b.status?.changed ?? 0;
  return (
    <section className="card backup" aria-label="Backup">
      <h2>Backup</h2>
      <p>
        Last backup: {sinceText(b.prefs.lastAt)}
        {b.prefs.lastAt !== null && changed > 0 && <span className="muted"> · {changed} session{changed === 1 ? '' : 's'} new since then</span>}
      </p>
      <div className="row wrap">
        <button className="primary" disabled={b.busy} onClick={() => void b.backUpNow().then((o) => setMsg(DONE[o]))}>Back up now</button>
        <label className="field inline">
          <span>Remind me</span>
          <select aria-label="Remind me" value={b.prefs.everyDays} onChange={(e) => b.setEvery(Number(e.target.value))}>
            {EVERY.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
          </select>
        </label>
      </div>
      {msg && <p className="muted small" role="status">{msg}</p>}
      <p className="muted small">
        Saves every profile with its games and settings. On iPhone choose <strong>Save to Files</strong> (iCloud Drive keeps it safe if the
        phone is lost). To restore, use Import below. Back up before deleting the app from the home screen: that deletes its data.
        {kept === true && ' This browser keeps the app\'s data when space runs low.'}
        {kept === false && ' This browser may clear the app\'s data when space runs low: back up regularly.'}
      </p>
    </section>
  );
}
