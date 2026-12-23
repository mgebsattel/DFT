import { useCallback, useEffect, useState } from 'react';
import { STANDARD_PROFILE, customProfile, gaussianModel, throwModelFor, type EvaluatorId, type StrategyOptions } from '@dft/core';
import { DEFAULT_SETTINGS, type Settings } from '@dft/storage';
import { useRepos } from './repos';

/** The player's strategy profile from their saved settings (standard if they changed nothing). */
/** Your measured doubles if they are switched on and there are any (phase 15). */
export function ratiosFromSettings(s: Settings): Readonly<Record<number, number>> | null {
  return s.useMyDoubles !== false && s.doubleRatios && Object.keys(s.doubleRatios).length ? s.doubleRatios : null;
}

export function profileFromSettings(s: Settings) {
  const weights = (s.strategyWeights ?? undefined) as Partial<Record<EvaluatorId, number>> | undefined;
  const ratios = ratiosFromSettings(s);
  return s.favouriteDoubles.length || weights || ratios
    ? customProfile({ name: 'You', favouriteDoubles: s.favouriteDoubles, ...(weights ? { weights } : {}), doubleRatios: ratios })
    : STANDARD_PROFILE;
}

/** Your throw model for advice: your scatter, with your measured doubles when they are on. Measuring uses `modelOf` (plain). */
export function adviceModelOf(s: Settings) {
  return throwModelFor({ throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}), doubleRatios: ratiosFromSettings(s) }) ?? gaussianModel(s.throwSigma);
}

/**
 * Saved settings (null while loading), up to date with every change made anywhere in the app, and a function that
 * changes some of them (phase 31). It resolves to false when they couldn't be saved; `SaveNotice` then says so.
 */
export function useSettings(): [Settings | null, (patch: Partial<Settings>) => Promise<boolean>] {
  const { settings } = useRepos();
  const [value, setValue] = useState<Settings | null>(null);
  useEffect(() => {
    let live = true, changed = false;
    const stop = settings.subscribe((s) => { changed = true; setValue(s); });
    // A change that arrives while loading is newer than what was loaded.
    void settings.load().then((s) => { if (live && !changed) setValue(s); });
    return () => { live = false; stop(); };
  }, [settings]);
  const save = useCallback((patch: Partial<Settings>) => settings.update(patch).then(() => true, () => false), [settings]);
  return [value, save];
}

export function useStrategyOptions(outRule: StrategyOptions['outRule'] = 'double'): StrategyOptions {
  const [s] = useSettings();
  return optionsFromSettings(s ?? DEFAULT_SETTINGS, outRule);
}

export function optionsFromSettings(s: Settings, outRule: StrategyOptions['outRule'] = 'double'): StrategyOptions {
  return { outRule, profile: profileFromSettings(s), ...(s.engine === 'skill' ? { throwModel: adviceModelOf(s) } : {}) };
}

/** Your scatter for a session that always needs one (simulated darts, Cricket's aim), whichever strategy you use. */
export const scatterConfig = (s: Settings) => ({ throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) });

/** What a drill config copies from the settings so the session keeps the strategy it was played with. */
export function strategyConfig(s: Settings) {
  return {
    favouriteDoubles: s.favouriteDoubles,
    ...(s.strategyWeights ? { weights: s.strategyWeights } : {}),
    ...(s.engine === 'skill' ? { throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) } : {}),
    // Copied into the session, so replays keep grading against the routes you were shown.
    ...(ratiosFromSettings(s) ? { doubleRatios: ratiosFromSettings(s)! } : {}),
  };
}
