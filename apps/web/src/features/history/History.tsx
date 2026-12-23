import { BackupSection } from '../../components/Backup';
import { useEffect, useMemo, useState } from 'react';
import type { CheckoutDrillConfig, CheckoutDrillSummary } from '@dft/modes';
import type { SessionRecord } from '@dft/storage';
import { useRepos } from '../../app/repos';
import { useProfiles } from '../../app/profiles';
import { navigate } from '../../app/router';
import { describeConfig } from '../checkout-trainer/describe';
import { describeSetupConfig } from '../setup-trainer/SetupTrainer';
import { MODE_REGISTRY, dartsCsv, isReadableSession, sessionsCsv, type DatedSession, type FinishDuelConfig, type SetupDrillConfig, type X01Config } from '@dft/modes';
import { useSettings } from '../../app/profile';
import { modelOf } from '../../app/plan';
import { dayOf } from '../../app/progress';
import { exportBundle, importBundle } from '@dft/storage';

type Row = SessionRecord<CheckoutDrillConfig, unknown, CheckoutDrillSummary>;

function describeSession(r: Row): string {
  switch (r.modeId) {
    case 'checkout-drill': return describeConfig(r.config);
    case 'setup-drill': return describeSetupConfig(r.config as unknown as SetupDrillConfig);
    case 'x01': {
      const c = r.config as unknown as X01Config;
      return `X01 ${c.startScore} · ${c.players.join(' v ')}`;
    }
    case 'finish-duel': {
      const c = r.config as unknown as FinishDuelConfig;
      return `Finish duel · ${c.min === c.max ? c.min : `${c.min}–${c.max}`} · v Computer (${c.opponent.name})`;
    }
    default: return MODE_REGISTRY.find((m) => m.id === r.modeId)?.name ?? r.modeId;
  }
}

function scoreText(r: Row): string {
  const s = r.summary as (CheckoutDrillSummary & Record<string, unknown>) | null;
  if (!s) return '–';
  if (r.modeId === 'x01') {
    const seat = r.seat ?? 0;
    const avg = Array.isArray(s.averages) ? (s.averages[seat] as number | null) : seat === 0 ? (s.average as number | null) : null;
    return avg == null ? '–' : `Ø ${avg.toFixed(1)}`;
  }
  if (r.modeId === 'bobs-27') return String(s.score);
  if (r.modeId === 'around-the-clock') {
    const targets = (r.config as { targets?: readonly number[] }).targets;
    return targets ? `${String(s.darts)} darts · ${targets.length} targets` : `${String(s.darts)} darts`;
  }
  if (r.modeId === 'scoring') return s.average == null ? '–' : `Ø ${(s.average as number).toFixed(1)}`;
  if (r.modeId === '121') return s.highest == null ? `0/${s.rounds}` : `up to ${String(s.highest)}`;
  if (r.modeId === 'finish-duel') return Array.isArray(s.score) ? s.score.join('–') : '–';
  if (r.modeId === 'cricket') return s.marksPerRound == null ? '–' : `${(s.marksPerRound as number).toFixed(1)} MPR`;
  const aims = s.aims as { best: number; decisions: number } | undefined;
  if (r.modeId === 'checkout-drill' && (r.config as { style?: string }).style === 'sim' && aims) return `${aims.best}/${aims.decisions} best aims`;
  return `${s.successes}/${s.rounds}`;
}

export function History() {
  const { sessions } = useRepos();
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = () => void sessions.list().then((r) => setRows(r as Row[]));
  useEffect(load, [sessions]); // eslint-disable-line react-hooks/exhaustive-deps

  // One session that can't be read must not take the list with it: it is marked, so it can be deleted (phase 31).
  const damaged = useMemo(() => new Set((rows ?? []).filter((r) => !isReadableSession(r)).map((r) => r.id)), [rows]);

  if (!rows) return <div className="page"><p className="muted">Loading…</p></div>;
  const totals = rows.filter((r) => (r.modeId === 'checkout-drill' && (r.config as { style?: string }).style !== 'sim') || r.modeId === 'setup-drill').reduce((t, r) => ({ rounds: t.rounds + (r.summary?.rounds ?? 0), ok: t.ok + (r.summary?.successes ?? 0) }), { rounds: 0, ok: 0 });

  return (
    <div className="page history">
      <h1>History</h1>
      <div className="split narrow-first">
      <div>
      <BackupSection sessions={rows} />
      <Transfer onImported={load} />
      </div>
      <div>
      {rows.length === 0 ? (
        <div className="empty">
          <p className="muted">No sessions yet.</p>
          <button className="primary" onClick={() => navigate('train')}>Start training</button>
        </div>
      ) : (
        <>
          <p className="muted">{rows.length} session{rows.length === 1 ? '' : 's'}{totals.rounds ? ` · drills: ${totals.ok}/${totals.rounds} rounds right (${Math.round((totals.ok / totals.rounds) * 100)}%)` : ''}</p>
          <ul className="sessions">
            {rows.map((r) => (
              <li key={r.id}>
                <button className="session-main" disabled={damaged.has(r.id)} onClick={() => navigate(`${r.modeId === 'setup-drill' ? 'setup' : r.modeId === 'checkout-drill' ? 'session' : 'game'}/${r.id}`)}>
                  <span className="session-title">{damaged.has(r.id) ? 'Damaged session' : describeSession(r)}</span>
                  <span className="muted small">{new Date(r.createdAt).toLocaleString()} {r.finished ? '' : '· in progress'}</span>
                </button>
                <span className="session-score">{damaged.has(r.id) ? '–' : scoreText(r)}</span>
                <button className="ghost small" aria-label="Delete session" onClick={() => void sessions.remove(r.id).then(load)}>✕</button>
              </li>
            ))}
          </ul>
        </>
      )}
      </div>
      </div>
    </div>
  );
}

/** Move sessions to another device: export a file here, import it there (merges; newer changes win). */
function Transfer({ onImported }: { onImported(): void }) {
  const repos = useRepos();
  const [msg, setMsg] = useState<string | null>(null);
  const [withSettings, setWithSettings] = useState(true);
  const [replaceSettings, setReplaceSettings] = useState(false);
  const { profiles, active, all } = useProfiles();
  const [everyone, setEveryone] = useState(false);
  async function doExport() {
    const bundle = everyone
      ? await exportBundle({ ...all, settings: repos.settings }, { settings: withSettings, allProfiles: true })
      : await exportBundle(repos, { settings: withSettings });
    const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `dft-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg(`Exported ${bundle.sessions.length} session${bundle.sessions.length === 1 ? '' : 's'}.`);
  }
  const [settings] = useSettings();
  /** Spreadsheet export (phase 25): this profile's sessions, or everyone's with a profile column. */
  async function doCsv(kind: 'darts' | 'sessions') {
    if (!settings) return;
    const rows = (await (everyone ? all.sessions : repos.sessions).list()) as (Row & DatedSession)[];
    const names = new Map(profiles.map((p) => [p.id, p.name]));
    const timeOf = (ts: number) => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const o = {
      model: modelOf(settings), dayOf, timeOf,
      ...(everyone ? { profileOf: (s: DatedSession) => names.get((s as Row).profileId ?? profiles[0]?.id ?? '') ?? '' } : {}),
    };
    const csv = kind === 'darts'
      ? dartsCsv(rows, o)
      : sessionsCsv(rows, { ...o, describe: (s) => describeSession(s as Row), result: (s) => scoreText(s as Row) });
    // The byte-order mark tells Excel the file is UTF-8 (en dashes, "Ø").
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `dft-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const n = csv.trimEnd().split('\r\n').length - 1;
    setMsg(`Exported ${n} ${kind === 'darts' ? `dart${n === 1 ? '' : 's'}` : `session${n === 1 ? '' : 's'}`} as CSV.`);
  }
  async function doImport(file: File) {
    try {
      // Merge against every profile's sessions (a scoped view would miss other profiles' copies), keep each
      // session's owner (no owner = the first profile, as for data from before profiles); settings go to this profile.
      const bundle = JSON.parse(await file.text());
      // A full backup names every profile's settings itself; older exports' settings go to this profile.
      const r = await importBundle(bundle?.profileSettings ? all : { ...all, settings: repos.settings }, bundle, { settings: replaceSettings, accepts: isReadableSession });
      setMsg(`Imported: ${r.added} added, ${r.updated} updated, ${r.kept} already up to date${r.skipped ? `; ${r.skipped} damaged session${r.skipped === 1 ? '' : 's'} left out` : ''}${r.profiles ? `; ${r.profiles} new profile${r.profiles === 1 ? '' : 's'}` : ''}${r.settings ? '; settings replaced' : ''}.`);
      onImported();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Import failed.');
    }
  }
  return (
    <div className="transfer">
      <div className="row">
        <button type="button" onClick={() => void doExport()}>Export</button>
        <label className="button-like">
          Import
          <input type="file" accept="application/json,.json" aria-label="Import" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void doImport(f); e.target.value = ''; }} />
        </label>
      </div>
      <div className="row">
        <span className="muted small">Spreadsheet:</span>
        <button type="button" className="small" onClick={() => void doCsv('darts')}>Darts (CSV)</button>
        <button type="button" className="small" onClick={() => void doCsv('sessions')}>Sessions (CSV)</button>
      </div>
      {profiles.length > 1 && (
        <label className="check small"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Export all profiles (otherwise only {active.name})</label>
      )}
      <label className="check small"><input type="checkbox" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} /> Include my settings in exports</label>
      <label className="check small"><input type="checkbox" checked={replaceSettings} onChange={(e) => setReplaceSettings(e.target.checked)} /> Also replace my settings when importing</label>
      {msg && <span className="muted small" role="status">{msg}</span>}
    </div>
  );
}
