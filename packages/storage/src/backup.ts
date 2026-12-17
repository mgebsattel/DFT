/**
 * Automatic backup (phase 10). Phones can lose a web app's data (an iPhone deletes it with the home-screen app),
 * so the app reminds you to save a backup file, e.g. to Files / iCloud Drive. A backup is an export of every
 * profile with its sessions and settings; restoring it is a normal import (merging, newer changes win).
 */
import { DEFAULT_PROFILE_ID, type Repositories, type SessionRecord, type SettingsRepository } from './repositories';
import { exportBundle, type ExportBundle } from './transfer';

export interface BackupPrefs {
  /** When the last backup was saved on this device (ms), or null. */
  readonly lastAt: number | null;
  /** Remind after this many days with something new; 0 = never. */
  readonly everyDays: number;
  /** "Later": no reminder before this time. */
  readonly snoozeUntil: number | null;
}

export const DEFAULT_BACKUP_PREFS: BackupPrefs = Object.freeze({ lastAt: null, everyDays: 7, snoozeUntil: null });

const DAY = 24 * 60 * 60 * 1000;
/** Before the first backup: remind once there are this many sessions, or the oldest is a day old. */
const FIRST_AFTER_SESSIONS = 3;

export interface BackupStatus {
  readonly due: boolean;
  /** Sessions new or changed since the last backup (all of them before the first). */
  readonly changed: number;
  readonly lastAt: number | null;
}

export function backupDue(p: BackupPrefs, sessions: readonly Pick<SessionRecord, 'updatedAt'>[], now: number): BackupStatus {
  const changed = p.lastAt === null ? sessions.length : sessions.filter((s) => s.updatedAt > p.lastAt!).length;
  const base = { changed, lastAt: p.lastAt };
  if (p.everyDays <= 0 || changed === 0 || (p.snoozeUntil !== null && p.snoozeUntil > now)) return { ...base, due: false };
  if (p.lastAt === null) {
    const oldest = Math.min(...sessions.map((s) => s.updatedAt));
    return { ...base, due: sessions.length >= FIRST_AFTER_SESSIONS || now - oldest >= DAY };
  }
  return { ...base, due: now - p.lastAt >= p.everyDays * DAY };
}

export const backupFileName = (now: number): string => `dft-backup-${new Date(now).toISOString().slice(0, 10)}.json`;

/** A profile's settings store (the first profile's is `repos.settings`, the others' come from the profile store). */
export const settingsOf = (repos: Repositories, profileId: string): SettingsRepository =>
  profileId === DEFAULT_PROFILE_ID ? repos.settings : repos.profiles.settingsFor(profileId);

/** Everything on this device: every profile with its sessions and settings. Pass the unscoped repositories. */
export async function createBackup(repos: Repositories): Promise<ExportBundle> {
  const bundle = await exportBundle(repos, { settings: true, allProfiles: true });
  const profileSettings: Record<string, NonNullable<ExportBundle['settings']>> = {};
  for (const p of bundle.profiles ?? []) profileSettings[p.id] = await settingsOf(repos, p.id).load();
  return { ...bundle, profileSettings };
}
