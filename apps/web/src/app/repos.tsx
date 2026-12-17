import { createContext, useContext, type ReactNode } from 'react';
import type { Repositories } from '@dft/storage';

const ReposContext = createContext<Repositories | null>(null);

export function ReposProvider({ repos, children }: { repos: Repositories; children: ReactNode }) {
  return <ReposContext.Provider value={repos}>{children}</ReposContext.Provider>;
}

export function useRepos(): Repositories {
  const r = useContext(ReposContext);
  if (!r) throw new Error('useRepos needs a <ReposProvider>');
  return r;
}
