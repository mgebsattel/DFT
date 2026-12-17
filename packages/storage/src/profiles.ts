/**
 * Profiles (phase 7): several players on one device. Sessions carry the owning profile; X01 games between
 * profiles also list every linked profile in `config.profiles`, so the game counts for each of them.
 * `scopeToProfile` gives the features a view of one profile's data, with the same interfaces as before.
 */
import {
  DEFAULT_PROFILE_ID, DEFAULT_PROFILE_NAME, newSessionId, type Profile, type ProfileRepository, type Repositories,
  type SessionRecord, type SessionRepository, type SettingsRepository,
} from './repositories';

export const ownerOf = (s: Pick<SessionRecord, 'profileId'>) => s.profileId ?? DEFAULT_PROFILE_ID;

/** The player index of `profileId` in a session, or null if the profile has no part in it. */
export function seatOf(s: SessionRecord, profileId: string): number | null {
  const linked = (s.config as { profiles?: readonly (string | null)[] } | null)?.profiles;
  const i = Array.isArray(linked) ? linked.indexOf(profileId) : -1;
  if (i >= 0) return i;
  return ownerOf(s) === profileId ? 0 : null;
}

function view(s: SessionRecord, profileId: string): SessionRecord | undefined {
  const seat = seatOf(s, profileId);
  if (seat === null) return undefined;
  return { ...s, seat };
}

function strip(s: SessionRecord, profileId: string): SessionRecord {
  const { seat: _seat, ...rest } = s;
  return rest.profileId ? rest : { ...rest, profileId };
}

/** One profile's view: its sessions (own and joined), its settings. Saving stamps new sessions with the profile. */
export function scopeToProfile(repos: Repositories, profileId: string): Repositories {
  const sessions: SessionRepository = {
    async save(s) { await repos.sessions.save(strip(s, profileId)); },
    async get(id) { const s = await repos.sessions.get(id); return s && view(s, profileId); },
    async list(q = {}) {
      const all = await repos.sessions.list({ ...(q.modeId ? { modeId: q.modeId } : {}) });
      const mine = all.map((s) => view(s, profileId)).filter((s): s is SessionRecord => !!s);
      return q.limit ? mine.slice(0, q.limit) : mine;
    },
    async remove(id) {
      // A game this profile only joined stays with its owner: the profile just leaves it.
      const s = await repos.sessions.get(id);
      if (s && ownerOf(s) !== profileId) {
        const seat = seatOf(s, profileId);
        if (seat === null) return;
        const cfg = s.config as { profiles: (string | null)[] };
        await repos.sessions.save({ ...s, config: { ...cfg, profiles: cfg.profiles.map((p, i) => (i === seat ? null : p)) } });
        return;
      }
      await repos.sessions.remove(id);
    },
  };
  const settings = profileId === DEFAULT_PROFILE_ID ? repos.settings : repos.profiles.settingsFor(profileId);
  return { sessions, settings, profiles: repos.profiles };
}

/** Storage-independent profile logic over a small key-value store. */
export interface ProfileStore {
  getProfiles(): Promise<Profile[]>;
  putProfile(p: Profile): Promise<void>;
  deleteProfile(id: string): Promise<void>;
  getActive(): Promise<string | undefined>;
  putActive(id: string): Promise<void>;
  settingsFor(id: string): SettingsRepository & { clear(): Promise<void> };
}

export function profileRepository(store: ProfileStore, sessions: SessionRepository): ProfileRepository {
  const list = async () => {
    const rows = await store.getProfiles();
    const first = rows.find((p) => p.id === DEFAULT_PROFILE_ID) ?? { id: DEFAULT_PROFILE_ID, name: DEFAULT_PROFILE_NAME, createdAt: 0 };
    return [first, ...rows.filter((p) => p.id !== DEFAULT_PROFILE_ID).sort((a, b) => a.createdAt - b.createdAt)];
  };
  const repo: ProfileRepository = {
    list,
    async create(name, id) {
      const p: Profile = { id: id ?? `p-${newSessionId()}`, name: name.trim() || 'Player', createdAt: Date.now() };
      await store.putProfile(p);
      return p;
    },
    async rename(id, name) {
      const p = (await list()).find((x) => x.id === id);
      if (!p) throw new Error(`No profile ${id}`);
      await store.putProfile({ ...p, name: name.trim() || p.name });
    },
    async remove(id) {
      if (id === DEFAULT_PROFILE_ID) throw new Error('The first profile can’t be removed.');
      for (const s of await sessions.list()) {
        const linked = (s.config as { profiles?: (string | null)[] } | null)?.profiles;
        const others = Array.isArray(linked) ? linked.filter((p): p is string => !!p && p !== id) : [];
        if (ownerOf(s) === id && others.length) {
          // A game with other profiles in it goes to the next of them instead of disappearing.
          await sessions.save({ ...s, profileId: others[0]!, config: { ...(s.config as object), profiles: linked!.map((p) => (p === id ? null : p)) } });
        } else if (ownerOf(s) === id) {
          await sessions.remove(s.id);
        } else if (Array.isArray(linked) && linked.includes(id)) {
          await sessions.save({ ...s, config: { ...(s.config as object), profiles: linked.map((p) => (p === id ? null : p)) } });
        }
      }
      await store.settingsFor(id).clear();
      await store.deleteProfile(id);
      if ((await store.getActive()) === id) await store.putActive(DEFAULT_PROFILE_ID);
    },
    async active() {
      const id = await store.getActive();
      return id && (await list()).some((p) => p.id === id) ? id : DEFAULT_PROFILE_ID;
    },
    setActive: (id) => store.putActive(id),
    settingsFor: (id) => store.settingsFor(id),
  };
  return repo;
}
