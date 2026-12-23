/** Set-up pages open the way you left them (phase 39): what you chose there when you last pressed Start, per mode and profile. */
import { useEffect, useState, type ReactNode } from 'react';
import type { Repositories } from '@dft/storage';
import { useRepos } from './repos';

type Choices = Record<string, unknown>;

/** The stored choices that still fit; the defaults for everything else (an older version or an edited backup may differ). */
export function restore<T extends object>(defaults: T, saved: unknown): T {
  if (!saved || typeof saved !== 'object') return defaults;
  const from = saved as Choices;
  return Object.fromEntries(Object.entries(defaults).map(([k, d]) => {
    const v = from[k];
    const fits = k === 'rounds' ? v === null || typeof v === 'number' : typeof v === typeof d && v !== null && Array.isArray(v) === Array.isArray(d);
    return [k, fits ? v : d];
  })) as T;
}

/** Stores what the page asked for. A failure must not keep the game from starting (`SaveNotice` reports it). */
async function remember(repos: Repositories, modeId: string, choices: object): Promise<void> {
  try {
    const { lastSetups } = await repos.settings.load();
    await repos.settings.update({ lastSetups: { ...lastSetups, [modeId]: choices } });
  } catch { /* see above */ }
}

/**
 * Shows a set-up form once your last choices are loaded, so they can't overwrite a quick tap. `save` takes the form's
 * choices: only what the page asks for, never what is worked out at the start (strategy, seeds, who starts at random).
 */
export function LastSetup<T extends object>({ modeId, defaults, children }: { modeId: string; defaults: T; children(last: T, save: (choices: T) => Promise<void>): ReactNode }) {
  const repos = useRepos();
  const [last, setLast] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    repos.settings.load().then((s) => s.lastSetups?.[modeId], () => null).then((saved) => { if (live) setLast(restore(defaults, saved)); });
    return () => { live = false; };
  }, [repos, modeId]); // eslint-disable-line react-hooks/exhaustive-deps
  return last && <>{children(last, (choices) => remember(repos, modeId, choices))}</>;
}
