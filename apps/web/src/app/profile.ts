import { useEffect, useState } from 'react';
import { STANDARD_PROFILE, customProfile, throwModelFor, type EvaluatorId, type StrategyOptions } from '@dft/core';
import { DEFAULT_SETTINGS, type Settings } from '@dft/storage';
import { useRepos } from './repos';

/** The player's strategy profile from their saved settings (standard if they changed nothing). */
export function profileFromSettings(s: Settings) {
  const weights = (s.strategyWeights ?? undefined) as Partial<Record<EvaluatorId, number>> | undefined;
  return s.favouriteDoubles.length || weights ? customProfile({ name: 'You', favouriteDoubles: s.favouriteDoubles, weights }) : STANDARD_PROFILE;
}

/** Saved settings, loaded once; null while loading. */
export function useSettings(): [Settings | null, (s: Settings) => Promise<void>] {
  const { settings } = useRepos();
  const [value, setValue] = useState<Settings | null>(null);
  useEffect(() => {
    void settings.load().then(setValue);
  }, [settings]);
  const save = async (s: Settings) => {
    await settings.save(s);
    setValue(s);
  };
  return [value, save];
}

export function useStrategyOptions(outRule: StrategyOptions['outRule'] = 'double'): StrategyOptions {
  const [s] = useSettings();
  return optionsFromSettings(s ?? DEFAULT_SETTINGS, outRule);
}

export function optionsFromSettings(s: Settings, outRule: StrategyOptions['outRule'] = 'double'): StrategyOptions {
  return { outRule, profile: profileFromSettings(s), ...(s.engine === 'skill' ? { throwModel: throwModelFor(s) } : {}) };
}

/** What a drill config copies from the settings so the session keeps the strategy it was played with. */
export function strategyConfig(s: Settings) {
  return {
    favouriteDoubles: s.favouriteDoubles,
    ...(s.strategyWeights ? { weights: s.strategyWeights } : {}),
    ...(s.engine === 'skill' ? { throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) } : {}),
  };
}
