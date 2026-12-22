import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_PROFILE_ID, scopeToProfile, type Profile, type Repositories } from '@dft/storage';
import { ReposProvider } from './repos';
import { useSaveTracker } from './saveStatus';

export interface ProfilesApi {
  readonly profiles: readonly Profile[];
  readonly active: Profile;
  /** Unscoped repositories (all profiles), for profile management and "export all". */
  readonly all: Repositories;
  switchTo(id: string): Promise<void>;
  create(name: string): Promise<Profile>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
}

const ProfilesContext = createContext<ProfilesApi | null>(null);

export function useProfiles(): ProfilesApi {
  const p = useContext(ProfilesContext);
  if (!p) throw new Error('useProfiles needs a <ProfilesProvider>');
  return p;
}

/**
 * Loads the profiles and gives everything below a view of the active profile's data (`useRepos`). Switching
 * profile remounts the pages, so nothing from the previous profile lingers.
 */
export function ProfilesProvider({ repos, children }: { repos: Repositories; children: (activeId: string) => ReactNode }) {
  const tracker = useSaveTracker();
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [activeId, setActiveId] = useState<string>(DEFAULT_PROFILE_ID);

  async function reload() {
    const [list, id] = await Promise.all([repos.profiles.list(), repos.profiles.active()]);
    setProfiles(list);
    setActiveId(id);
  }
  useEffect(() => { void reload(); }, [repos]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = profiles?.find((p) => p.id === activeId) ?? profiles?.[0] ?? null;
  // One scoped view per profile, kept across renders (the refit check remembers it, phase 18).
  const scoped = useMemo(() => (active ? tracker.guard(scopeToProfile(repos, active.id)) : null), [repos, active?.id, tracker]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!profiles || !active || !scoped) return null;
  const api: ProfilesApi = {
    profiles,
    active,
    all: repos,
    async switchTo(id) { await repos.profiles.setActive(id); await reload(); },
    async create(name) { const p = await repos.profiles.create(name); await reload(); return p; },
    async rename(id, name) { await repos.profiles.rename(id, name); await reload(); },
    async remove(id) { await repos.profiles.remove(id); await reload(); },
  };
  return (
    <ProfilesContext.Provider value={api}>
      <ReposProvider key={active.id} repos={scoped}>{children(active.id)}</ReposProvider>
    </ProfilesContext.Provider>
  );
}
