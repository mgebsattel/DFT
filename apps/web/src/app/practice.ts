/** Starts any ready-made practice (phase 37): the training plan, the analysis pages and the end of a game all use this. */
import { aroundTheClock, bobs27, finishDuel, oneTwentyOne, scoring, setupDrill, type PracticeStart, type SetupDrillConfig } from '@dft/modes';
import { newSessionId, type Repositories } from '@dft/storage';
import { startDrill } from '../features/checkout-trainer/start';
import { evenOpponent } from '../features/games/computer';
import { startGame } from '../features/games/session';
import { strategyConfig } from './profile';
import { navigate } from './router';

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** Create a set-up session with the player's current strategy, save it and open it. */
export async function startSetupDrill(repos: Repositories, config: Omit<SetupDrillConfig, 'seed' | 'favouriteDoubles'>): Promise<string> {
  const full: SetupDrillConfig = { ...config, seed: newSeed(), ...strategyConfig(await repos.settings.load()) };
  const now = Date.now();
  const id = newSessionId();
  await repos.sessions.save({ id, modeId: setupDrill.id, config: full, events: [], createdAt: now, updatedAt: now, finished: false, summary: setupDrill.summary(setupDrill.init(full)) });
  navigate(`setup/${id}`);
  return id;
}

/** Creates the session with your strategy (and your saved out rule, unless the practice has its own) and opens it. */
export async function startPractice(repos: Repositories, start: PracticeStart): Promise<string> {
  const s = await repos.settings.load();
  const rule = { outRule: s.outRule };
  switch (start.modeId) {
    case 'checkout-drill': return startDrill(repos, { ...rule, ...start.config }, false);
    case 'setup-drill': return startSetupDrill(repos, { ...rule, ...start.config });
    case '121': return startGame(repos, oneTwentyOne, { ...rule, ...start.config, ...strategyConfig(s) });
    case 'finish-duel': return startGame(repos, finishDuel, { ...rule, ...start.config, ...strategyConfig(s), opponent: evenOpponent(s), firstThrow: 0, seed: newSeed() });
    case 'around-the-clock': return startGame(repos, aroundTheClock, start.config);
    case 'bobs-27': return startGame(repos, bobs27, start.config);
    case 'scoring': return startGame(repos, scoring, start.config);
  }
}
