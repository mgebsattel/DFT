import Dexie, { type Table } from 'dexie';
import { profileRepository } from './profiles';
import {
  DEFAULT_SETTINGS, type Profile, type Repositories, type SessionQuery, type SessionRecord, type SessionRepository, type Settings,
  SettingsListeners, type SettingsRepository,
} from './repositories';

/** 'settings' = the first profile's, 'settings:<id>' = another profile's, 'active-profile' = the profile in use. */
interface SettingsRow { key: string; value: unknown }

/** IndexedDB schema. Bump the version and add an upgrade when the shape of stored data changes. */
export class DftDatabase extends Dexie {
  sessions!: Table<SessionRecord, string>;
  settings!: Table<SettingsRow, string>;
  profiles!: Table<Profile, string>;

  constructor(name = 'dft') {
    super(name);
    this.version(1).stores({
      sessions: 'id, modeId, createdAt, updatedAt',
      settings: 'key',
    });
    // Phase 7: profiles. Existing sessions keep no profile id and belong to the first profile, so no data moves.
    this.version(2).stores({ profiles: 'id, createdAt' });
  }
}

export class DexieSessionRepository implements SessionRepository {
  constructor(private readonly db: DftDatabase) {}

  async save(session: SessionRecord): Promise<void> {
    await this.db.sessions.put(structuredClone(session));
  }
  get(id: string): Promise<SessionRecord | undefined> {
    return this.db.sessions.get(id);
  }
  async list(q: SessionQuery = {}): Promise<SessionRecord[]> {
    if (q.modeId) {
      const rows = await this.db.sessions.where('modeId').equals(q.modeId).toArray();
      return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, q.limit || undefined);
    }
    const newest = this.db.sessions.orderBy('createdAt').reverse();
    return (q.limit ? newest.limit(q.limit) : newest).toArray();
  }
  async remove(id: string): Promise<void> {
    await this.db.sessions.delete(id);
  }
}

export class DexieSettingsRepository implements SettingsRepository {
  private readonly listeners = new SettingsListeners();
  readonly subscribe = this.listeners.subscribe;
  constructor(private readonly db: DftDatabase, private readonly key = 'settings') {}

  async load(): Promise<Settings> {
    const row = await this.db.settings.get(this.key);
    return { ...DEFAULT_SETTINGS, ...(row?.value as Partial<Settings> | undefined) };
  }
  async save(settings: Settings): Promise<void> {
    await this.db.settings.put({ key: this.key, value: structuredClone(settings) });
    this.listeners.notify(await this.load());
  }
  async update(patch: Partial<Settings>): Promise<Settings> {
    // Read and write in one transaction, so changes made at the same time (or in another tab) all stay.
    const next = await this.db.transaction('rw', this.db.settings, async () => {
      const merged = { ...(await this.load()), ...patch };
      await this.db.settings.put({ key: this.key, value: structuredClone(merged) });
      return merged;
    });
    this.listeners.notify(next);
    return next;
  }
  async clear(): Promise<void> {
    await this.db.settings.delete(this.key);
  }
}

export function createDexieRepositories(name?: string): Repositories {
  const db = new DftDatabase(name);
  const sessions = new DexieSessionRepository(db);
  // One object per profile, so everyone who changes or watches its settings shares the listeners.
  const perProfile = new Map<string, DexieSettingsRepository>();
  const store = {
    getProfiles: () => db.profiles.toArray(),
    putProfile: async (p: Profile) => { await db.profiles.put(p); },
    deleteProfile: async (id: string) => { await db.profiles.delete(id); },
    getActive: async () => (await db.settings.get('active-profile'))?.value as string | undefined,
    putActive: async (id: string) => { await db.settings.put({ key: 'active-profile', value: id }); },
    settingsFor(id: string) {
      let r = perProfile.get(id);
      if (!r) perProfile.set(id, (r = new DexieSettingsRepository(db, `settings:${id}`)));
      return r;
    },
  };
  return { sessions, settings: new DexieSettingsRepository(db), profiles: profileRepository(store, sessions) };
}
