import { finishPool } from '@dft/core';
import { checkoutDrill, finishStats, weaknessWeights, withoutStrategy, type CheckoutDrillConfig } from '@dft/modes';
import { newSessionId, type Repositories } from '@dft/storage';
import { navigate } from '../../app/router';
import { strategyConfig } from '../../app/profile';
import { drillSessions, loadBoardFinishes } from '../stats/load';

/**
 * "Weakest first" with your weaknesses as they are now, frozen into the session so replays draw the same finishes. A quiz
 * is weighted by your quiz answers, a drill at the board by the finishes you threw in any mode. Finishes you chose stay.
 */
export async function withWeights<C extends Pick<CheckoutDrillConfig, 'source' | 'style' | 'dartsPerVisit' | 'outRule'>>(repos: Repositories, config: C): Promise<C> {
  const { source } = config;
  if (source.kind !== 'weighted' || source.chosen) return config;
  const rows = await repos.sessions.list();
  const stats = config.style === 'quiz' ? finishStats(drillSessions(rows), { style: 'quiz' }) : await loadBoardFinishes(rows, await repos.settings.load());
  return { ...config, source: { ...source, weights: weaknessWeights(stats, finishPool({ ...source, dartsLeft: config.dartsPerVisit, outRule: config.outRule })) } };
}

/** Create a drill session with the player's current strategy, save it and open it. */
export async function startDrill(repos: Repositories, config: Omit<CheckoutDrillConfig, 'seed' | 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec'>, rememberSetup = true): Promise<string> {
  const s = await repos.settings.load();
  // Strategy and scatter come from the settings only: a remembered config (e.g. from a simulated session) may carry old ones.
  const full: CheckoutDrillConfig = {
    ...withoutStrategy(config),
    seed: Math.floor(Math.random() * 2 ** 31),
    ...strategyConfig(s),
    // Simulated (phase 20): always your scatter, which throws the darts and ranks the aims.
    ...(config.style === 'sim' ? { throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) } : {}),
  };
  const state = checkoutDrill.init(full);
  const now = Date.now();
  const id = newSessionId();
  await repos.sessions.save({ id, modeId: checkoutDrill.id, config: full, events: [], createdAt: now, updatedAt: now, finished: false, summary: checkoutDrill.summary(state) });
  if (rememberSetup) await repos.settings.update({ outRule: full.outRule, lastDrillConfig: full });
  navigate(`session/${id}`);
  return id;
}
