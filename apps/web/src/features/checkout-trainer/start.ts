import { checkoutDrill, type CheckoutDrillConfig } from '@dft/modes';
import { newSessionId, type Repositories } from '@dft/storage';
import { navigate } from '../../app/router';
import { strategyConfig } from '../../app/profile';

/** Create a drill session with the player's current strategy, save it and open it. */
export async function startDrill(repos: Repositories, config: Omit<CheckoutDrillConfig, 'seed' | 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec'>, rememberSetup = true): Promise<string> {
  const s = await repos.settings.load();
  // Strategy and scatter come from the settings only: a remembered config (e.g. from a simulated session) may carry old ones.
  const { seed: _s, favouriteDoubles: _f, weights: _w, throwSigma: _t, throwSpec: _x, doubleRatios: _d, ...rest } = config as Partial<CheckoutDrillConfig> & typeof config;
  const full: CheckoutDrillConfig = {
    ...rest,
    seed: Math.floor(Math.random() * 2 ** 31),
    ...strategyConfig(s),
    // Simulated (phase 20): always your scatter, which throws the darts and ranks the aims.
    ...(config.style === 'sim' ? { throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) } : {}),
  };
  const state = checkoutDrill.init(full);
  const now = Date.now();
  const id = newSessionId();
  await repos.sessions.save({ id, modeId: checkoutDrill.id, config: full, events: [], createdAt: now, updatedAt: now, finished: false, summary: checkoutDrill.summary(state) });
  if (rememberSetup) await repos.settings.save({ ...s, outRule: full.outRule, lastDrillConfig: full });
  navigate(`session/${id}`);
  return id;
}
