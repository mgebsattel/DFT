/** Phase 10 – automatic backup: when to remind, and a backup file that restores everything on a fresh device. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, backupDue, backupFileName, createBackup, createMemoryRepositories, importBundle, newSessionId, scopeToProfile,
  type BackupPrefs, type SessionRecord,
} from '@dft/storage';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 17, 12);
const session = (updatedAt: number): Pick<SessionRecord, 'updatedAt'> => ({ updatedAt });
const prefs = (p: Partial<BackupPrefs> = {}): BackupPrefs => ({ lastAt: null, everyDays: 7, snoozeUntil: null, ...p });

describe('Phase 10 – automatic backup', () => {
  it('reminds when there is something new and the last backup is older than the chosen interval', () => {
    const old = NOW - 10 * DAY;
    const s = backupDue(prefs({ lastAt: old }), [session(old - DAY), session(NOW - DAY), session(NOW - 2 * DAY)], NOW);
    expect(s).toMatchObject({ due: true, changed: 2 });
    // Nothing new since the backup: no reminder, however old it is.
    expect(backupDue(prefs({ lastAt: old }), [session(old - DAY)], NOW).due).toBe(false);
    // Backed up recently: not yet.
    expect(backupDue(prefs({ lastAt: NOW - 2 * DAY }), [session(NOW - DAY)], NOW).due).toBe(false);
    // Off.
    expect(backupDue(prefs({ lastAt: old, everyDays: 0 }), [session(NOW - DAY)], NOW).due).toBe(false);
  });

  it('never backed up: reminds once there are a few sessions or the first is a day old; "later" snoozes for a day', () => {
    expect(backupDue(prefs(), [session(NOW - 60_000)], NOW).due).toBe(false);
    expect(backupDue(prefs(), [session(NOW), session(NOW), session(NOW)], NOW).due).toBe(true);
    expect(backupDue(prefs(), [session(NOW - 2 * DAY)], NOW).due).toBe(true);
    expect(backupDue(prefs(), [], NOW).due).toBe(false);
    expect(backupDue(prefs({ snoozeUntil: NOW + DAY }), [session(NOW - 2 * DAY)], NOW).due).toBe(false);
    expect(backupDue(prefs({ snoozeUntil: NOW - 1 }), [session(NOW - 2 * DAY)], NOW).due).toBe(true);
  });

  it('a backup holds every profile with its sessions and settings, and restores them on a fresh device', async () => {
    const a = createMemoryRepositories();
    const max = await a.profiles.create('Max');
    const now = Date.now();
    const save = (owner: string) => a.sessions.save({ id: newSessionId(), modeId: '121', config: {}, events: [], createdAt: now, updatedAt: now, finished: true, summary: null, profileId: owner } as SessionRecord);
    await save('default');
    await save(max.id);
    await a.settings.save({ ...DEFAULT_SETTINGS, throwSigma: 21 });
    await a.profiles.settingsFor(max.id).save({ ...DEFAULT_SETTINGS, throwSigma: 13, favouriteDoubles: [16] });

    const backup = await createBackup(a);
    expect(backup.sessions).toHaveLength(2);
    expect(backup.profiles?.map((p) => p.name)).toContain('Max');

    const b = createMemoryRepositories();
    const r = await importBundle(b, JSON.parse(JSON.stringify(backup)), { settings: true });
    expect(r).toMatchObject({ added: 2, profiles: 1, settings: true });
    expect((await b.settings.load()).throwSigma).toBe(21);
    const restored = await scopeToProfile(b, max.id).settings.load();
    expect(restored).toMatchObject({ throwSigma: 13, favouriteDoubles: [16] });
  });

  it('a new profile gets its settings back even when you keep your own', async () => {
    const a = createMemoryRepositories();
    const ann = await a.profiles.create('Ann');
    await a.profiles.settingsFor(ann.id).save({ ...DEFAULT_SETTINGS, throwSigma: 9 });
    const b = createMemoryRepositories();
    await b.settings.save({ ...DEFAULT_SETTINGS, throwSigma: 30 });
    await importBundle(b, await createBackup(a)); // without settings: yours stay
    expect((await b.settings.load()).throwSigma).toBe(30);
    expect((await scopeToProfile(b, ann.id).settings.load()).throwSigma).toBe(9);
  });

  it('names backup files by date', () => {
    expect(backupFileName(NOW)).toBe('dft-backup-2026-12-17.json');
  });
});
