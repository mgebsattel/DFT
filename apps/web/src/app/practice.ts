/** Starts ready-made practice (phase 37: the training plan, the analysis pages, the end of a game) and rematches (phase 39). */
import {
  aroundTheClock, bobs27, cricket, finishDuel, oneTwentyOne, rematchConfig, scoring, setupDrill, withoutStrategy, x01,
  type CheckoutDrillConfig, type GameMode, type PracticeStart, type SetupDrillConfig,
} from '@dft/modes';
import { newSessionId, type Repositories } from '@dft/storage';
import { startDrill, withWeights } from '../features/checkout-trainer/start';
import { evenOpponent } from '../features/games/computer';
import { startGame } from '../features/games/session';
import { scatterConfig, strategyConfig } from './profile';
import { navigate } from './router';

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** Create a set-up session with the player's current strategy, save it and open it. */
export async function startSetupDrill(repos: Repositories, config: Omit<SetupDrillConfig, 'seed' | 'favouriteDoubles'>): Promise<string> {
  const full: SetupDrillConfig = { ...withoutStrategy(config), seed: newSeed(), ...strategyConfig(await repos.settings.load()) };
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

const GAMES = new Map([x01, oneTwentyOne, finishDuel, scoring, aroundTheClock, bobs27, cricket].map((m) => [m.id, m as unknown as GameMode<unknown, unknown, { type: string }>]));

/** The same settings again (see `rematchConfig`), opened at once. What the set-up pages remember doesn't change. */
export async function startRematch(repos: Repositories, session: { readonly modeId: string; readonly config: unknown }): Promise<string> {
  const s = await repos.settings.load();
  const config = rematchConfig(session, { strategy: strategyConfig(s), scatter: scatterConfig(s), seed: newSeed(), even: evenOpponent(s) });
  if (session.modeId === 'checkout-drill') {
    const drill = config as CheckoutDrillConfig;
    // A drill of only some finishes (you chose them, or the plan took your weakest) has no weight for the others: keep it so.
    // "Weakest first" over a range never has a zero.
    if (drill.source.kind === 'weighted' && Object.values(drill.source.weights).includes(0)) return startDrill(repos, drill, false);
    // If your weaknesses can't be worked out, the ones from last time still make a good session.
    return startDrill(repos, await withWeights(repos, drill).catch((e: unknown) => { console.error('Your weakest finishes could not be worked out', e); return drill; }), false);
  }
  if (session.modeId === 'setup-drill') return startSetupDrill(repos, config as SetupDrillConfig);
  const mode = GAMES.get(session.modeId);
  if (!mode) throw new Error(`Unknown mode ${session.modeId}`);
  return startGame(repos, mode, config);
}
