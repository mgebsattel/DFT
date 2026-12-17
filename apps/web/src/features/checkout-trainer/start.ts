import { checkoutDrill, type CheckoutDrillConfig } from '@dft/modes';
import { newSessionId, type Repositories } from '@dft/storage';
import { navigate } from '../../app/router';
import { strategyConfig } from '../../app/profile';

/** Create a drill session with the player's current strategy, save it and open it. */
export async function startDrill(repos: Repositories, config: Omit<CheckoutDrillConfig, 'seed' | 'favouriteDoubles' | 'weights' | 'throwSigma' | 'throwSpec'>, rememberSetup = true): Promise<string> {
  const s = await repos.settings.load();
  const full: CheckoutDrillConfig = {
    ...config,
    seed: Math.floor(Math.random() * 2 ** 31),
    ...strategyConfig(s),
  };
  const state = checkoutDrill.init(full);
  const now = Date.now();
  const id = newSessionId();
  await repos.sessions.save({ id, modeId: checkoutDrill.id, config: full, events: [], createdAt: now, updatedAt: now, finished: false, summary: checkoutDrill.summary(state) });
  if (rememberSetup) await repos.settings.save({ ...s, outRule: full.outRule, lastDrillConfig: full });
  navigate(`session/${id}`);
  return id;
}
