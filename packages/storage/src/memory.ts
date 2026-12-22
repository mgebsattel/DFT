import { profileRepository } from './profiles';
import {
  DEFAULT_SETTINGS, type Profile, type Repositories, type SessionQuery, type SessionRecord, type SessionRepository, type Settings,
  SettingsListeners, type SettingsRepository,
} from './repositories';

const clone = <T>(v: T): T => structuredClone(v);

export class MemorySessionRepository implements SessionRepository {
  private readonly rows = new Map<string, SessionRecord>();

  async save(session: SessionRecord): Promise<void> {
    this.rows.set(session.id, clone(session));
  }
  async get(id: string): Promise<SessionRecord | undefined> {
    const r = this.rows.get(id);
    return r && clone(r);
  }
  async list(q: SessionQuery = {}): Promise<SessionRecord[]> {
    return [...this.rows.values()]
      .filter((r) => !q.modeId || r.modeId === q.modeId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, q.limit ?? Infinity)
      .map(clone);
  }
  async remove(id: string): Promise<void> {
    this.rows.delete(id);
  }
}

export class MemorySettingsRepository implements SettingsRepository {
  private value: Settings = DEFAULT_SETTINGS;
  private readonly listeners = new SettingsListeners();
  readonly subscribe = this.listeners.subscribe;
  async load(): Promise<Settings> {
    return clone(this.value);
  }
  async save(settings: Settings): Promise<void> {
    this.value = clone(settings);
    this.listeners.notify(clone(this.value));
  }
  async update(patch: Partial<Settings>): Promise<Settings> {
    await this.save({ ...this.value, ...patch });
    return clone(this.value);
  }
}

export function createMemoryRepositories(): Repositories {
  const sessions = new MemorySessionRepository();
  const profiles = new Map<string, Profile>();
  const settings = new Map<string, MemorySettingsRepository>();
  let active: string | undefined;
  const store = {
    getProfiles: async () => [...profiles.values()].map(clone),
    putProfile: async (p: Profile) => { profiles.set(p.id, clone(p)); },
    deleteProfile: async (id: string) => { profiles.delete(id); },
    getActive: async () => active,
    putActive: async (id: string) => { active = id; },
    settingsFor(id: string) {
      let r = settings.get(id);
      if (!r) settings.set(id, (r = new MemorySettingsRepository()));
      return Object.assign(r, { clear: async () => { settings.delete(id); } });
    },
  };
  return { sessions, settings: new MemorySettingsRepository(), profiles: profileRepository(store, sessions) };
}
