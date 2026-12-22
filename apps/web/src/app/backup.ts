/**
 * Automatic backup on this device (phase 10): reminder settings in localStorage (they belong to the device,
 * not a profile), and "Back up now": the share sheet where the phone can share files (iPhone: Save to Files /
 * iCloud Drive), a download elsewhere.
 */
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_BACKUP_PREFS, backupDue, backupFileName, createBackup, type BackupPrefs, type BackupStatus } from '@dft/storage';
import { useProfiles } from './profiles';

export const BACKUP_PREFS_KEY = 'dft.backup';

export function loadBackupPrefs(): BackupPrefs {
  try {
    const raw = localStorage.getItem(BACKUP_PREFS_KEY);
    return raw ? { ...DEFAULT_BACKUP_PREFS, ...(JSON.parse(raw) as Partial<BackupPrefs>) } : DEFAULT_BACKUP_PREFS;
  } catch {
    return DEFAULT_BACKUP_PREFS;
  }
}

function saveBackupPrefs(p: BackupPrefs) {
  try { localStorage.setItem(BACKUP_PREFS_KEY, JSON.stringify(p)); } catch { /* private mode: reminders just won't stick */ }
}

/** Ask the browser not to clear this app's data when space runs low (granted for installed apps). */
export async function protectStorage(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return null;
  }
}

export type BackupOutcome = 'shared' | 'downloaded' | 'cancelled';

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Share the file where possible (call straight from a tap: Safari needs it), else download it. */
async function saveFile(file: File): Promise<BackupOutcome> {
  if (navigator.canShare?.({ files: [file] }) && navigator.share) {
    try {
      await navigator.share({ files: [file], title: 'DFT backup' });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      // Not allowed (e.g. the tap was too long ago) or not supported: fall back to a download.
    }
  }
  download(file);
  return 'downloaded';
}

/**
 * Backup state for this device plus actions. The file is prepared in advance so a tap can share it at once: when a
 * backup is due, or `always` where there is a button all the time. `data`: prepare it again when this changes.
 */
export function useBackup({ always = false, data }: { always?: boolean; data?: unknown } = {}) {
  const { all } = useProfiles();
  const [prefs, setPrefs] = useState<BackupPrefs>(loadBackupPrefs);
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (p: BackupPrefs) => {
    setFile(null); // never share an outdated one
    const next = backupDue(p, await all.sessions.list(), Date.now());
    setStatus(next);
    if (!always && !next.due) return;
    const bundle = await createBackup(all);
    setFile(new File([JSON.stringify(bundle)], backupFileName(Date.now()), { type: 'application/json' }));
  }, [all, always]);
  useEffect(() => { void refresh(prefs); }, [refresh, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (patch: Partial<BackupPrefs>) => {
    const next = { ...prefs, ...patch };
    saveBackupPrefs(next);
    setPrefs(next);
    void refresh(next);
    return next;
  };

  async function backUpNow(): Promise<BackupOutcome> {
    setBusy(true);
    try {
      const f = file ?? new File([JSON.stringify(await createBackup(all))], backupFileName(Date.now()), { type: 'application/json' });
      const outcome = await saveFile(f);
      if (outcome !== 'cancelled') update({ lastAt: Date.now(), snoozeUntil: null });
      return outcome;
    } finally {
      setBusy(false);
    }
  }

  const later = () => update({ snoozeUntil: Date.now() + 24 * 60 * 60 * 1000 });
  const setEvery = (everyDays: number) => update({ everyDays });
  return { prefs, status, busy, backUpNow, later, setEvery };
}

/** "today", "yesterday", "3 days ago", or "never". */
export function sinceText(at: number | null, now = Date.now()): string {
  if (at === null) return 'never';
  const day = (t: number) => Math.floor((t - new Date(t).getTimezoneOffset() * 60_000) / 86_400_000);
  const d = day(now) - day(at);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}
