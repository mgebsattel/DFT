/**
 * Moving sessions between devices without a server: export everything to a JSON bundle, import it on the
 * other device. Import merges by session id; when both sides have a session, the one changed last wins.
 */
import { DEFAULT_PROFILE_ID, DEFAULT_SETTINGS, type Profile, type Repositories, type SessionRecord, type Settings } from './repositories';
import { ownerOf } from './profiles';

export const BUNDLE_FORMAT = 'dft-export';

export interface ExportBundle {
  readonly format: typeof BUNDLE_FORMAT;
  readonly version: 1;
  readonly exportedAt: number;
  readonly sessions: readonly SessionRecord[];
  /** Strategy, skill and other settings, when exported with them (phase 6). */
  readonly settings?: Settings;
  /** The profiles the sessions belong to (phase 7). Imported profiles are added if they are new. */
  readonly profiles?: readonly Profile[];
  /** Every profile's settings by profile id (full backups, phase 10). */
  readonly profileSettings?: Readonly<Record<string, Settings>>;
}

export interface ImportResult {
  readonly added: number;
  readonly updated: number;
  readonly kept: number;
  /** Entries left out because they are damaged (phase 31); absent when there are none. */
  readonly skipped?: number;
  /** True if settings were imported (only on request). */
  readonly settings?: boolean;
  /** Profiles added. */
  readonly profiles?: number;
}

/**
 * Export the sessions `repos` shows (pass a `scopeToProfile` view for one profile) with the profiles they
 * belong to. `allProfiles` on the unscoped repositories exports every profile.
 */
export async function exportBundle(repos: Repositories, opts: { settings?: boolean; allProfiles?: boolean } = {}): Promise<ExportBundle> {
  const sessions = (await repos.sessions.list()).map(({ seat: _seat, ...s }) => s);
  const owners = new Set(sessions.map(ownerOf));
  const profiles = (await repos.profiles.list()).filter((p) => opts.allProfiles || owners.has(p.id));
  return {
    format: BUNDLE_FORMAT, version: 1, exportedAt: Date.now(), sessions, profiles,
    ...(opts.settings ? { settings: await repos.settings.load() } : {}),
  };
}

function isSession(x: unknown): x is SessionRecord {
  const s = x as SessionRecord;
  const object = (v: unknown) => !!v && typeof v === 'object';
  return object(s) && typeof s.id === 'string' && s.id !== '' && typeof s.modeId === 'string' && object(s.config)
    && Array.isArray(s.events) && s.events.every((e) => object(e) && typeof (e as { type?: unknown }).type === 'string')
    && Number.isFinite(s.createdAt) && Number.isFinite(s.updatedAt) // sessions without a creation time would never be listed
    && (s.summary === null || s.summary === undefined || object(s.summary));
}

/**
 * Import sessions (merged), and the bundle's settings too when `settings` is set and the bundle has them. Damaged
 * sessions are left out: the shape is checked here, and `accepts` lets the app ask the session's mode.
 */
export async function importBundle(repos: Repositories, bundle: ExportBundle, opts: { settings?: boolean; accepts?: (s: SessionRecord) => boolean } = {}): Promise<ImportResult> {
  if (!bundle || bundle.format !== BUNDLE_FORMAT || !Array.isArray(bundle.sessions)) throw new Error('This file is not a DFT export.');
  if (bundle.version !== 1) throw new Error(`Unsupported export version ${String(bundle.version)}.`);
  let added = 0, updated = 0, kept = 0, skipped = 0, newProfiles = 0;
  const created = new Set<string>();
  if (Array.isArray(bundle.profiles)) {
    const known = new Set((await repos.profiles.list()).map((p) => p.id));
    for (const p of bundle.profiles) {
      if (!p || typeof p.id !== 'string' || p.id === DEFAULT_PROFILE_ID || known.has(p.id)) continue;
      await repos.profiles.create(String(p.name), p.id);
      created.add(p.id);
      newProfiles++;
    }
  }
  // A full backup carries every profile's settings: new profiles always get theirs back, existing ones only
  // when settings are to be replaced.
  const perProfile = bundle.profileSettings && typeof bundle.profileSettings === 'object' ? bundle.profileSettings : null;
  let settingsRestored = false;
  if (perProfile) {
    for (const [id, s] of Object.entries(perProfile)) {
      if (!s || typeof s !== 'object' || !(created.has(id) || opts.settings)) continue;
      if (id !== DEFAULT_PROFILE_ID && !created.has(id) && !(await repos.profiles.list()).some((p) => p.id === id)) continue;
      await (id === DEFAULT_PROFILE_ID ? repos.settings : repos.profiles.settingsFor(id)).save({ ...DEFAULT_SETTINGS, ...s });
      if (!created.has(id)) settingsRestored = true;
    }
  }
  for (const s of bundle.sessions) {
    if (!isSession(s) || (opts.accepts && !opts.accepts(s))) { skipped++; continue; }
    const mine = await repos.sessions.get(s.id);
    if (!mine) { await repos.sessions.save(s); added++; }
    else if (s.updatedAt > mine.updatedAt) { await repos.sessions.save(s); updated++; }
    else kept++;
  }
  const counts = { added, updated, kept, ...(skipped ? { skipped } : {}) };
  if (perProfile) {
    return { ...counts, ...(settingsRestored ? { settings: true } : {}), ...(newProfiles ? { profiles: newProfiles } : {}) };
  }
  if (opts.settings && bundle.settings && typeof bundle.settings === 'object') {
    await repos.settings.save({ ...DEFAULT_SETTINGS, ...bundle.settings });
    return { ...counts, settings: true, ...(newProfiles ? { profiles: newProfiles } : {}) };
  }
  return { ...counts, ...(newProfiles ? { profiles: newProfiles } : {}) };
}
