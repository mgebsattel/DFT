/** Quicker restarts (phase 39): the config of a rematch, and the sessions you can carry on with. */
import type { StoredSession } from '../calibration';
import { checkoutDrill, type StrategyFields } from '../checkout-drill/checkout-drill';
import { effectiveEvents } from '../game-mode';
import { isReadableSession } from '../readable';
import { setupDrill } from '../setup-drill/setup-drill';
import { x01, type X01Config } from '../x01/x01';
import { cricket, type CricketConfig } from './cricket';
import { finishDuel, type FinishDuelConfig } from './finish-duel';
import { oneTwentyOne } from './one-twenty-one';

type Strategy = Omit<StrategyFields, 'outRule'>;

/** A config without the strategy copied into it. Copying a new one on top isn't enough: it leaves out what you switched off. */
export function withoutStrategy<C extends object>(config: C): Omit<C, keyof Strategy> {
  const { favouriteDoubles: _f, weights: _w, throwSigma: _t, throwSpec: _x, doubleRatios: _d, ...rest } = config as C & Partial<Strategy>;
  return rest as Omit<C, keyof Strategy>;
}

export interface RematchOptions {
  /** Your strategy as it is now. */
  readonly strategy: Strategy;
  /** Your scatter as it is now, for modes that need one whatever the strategy. */
  readonly scatter: Pick<Strategy, 'throwSigma' | 'throwSpec'>;
  readonly seed: number;
  /** The computer at your own level as it is now. */
  readonly even: FinishDuelConfig['opponent'];
}

/**
 * The same settings again: your strategy as it is now, new random draws, and with opponents the next player starts
 * (as between legs and rounds; a random start was drawn when the game began, so it can't be drawn again).
 */
export function rematchConfig(session: Pick<StoredSession, 'modeId' | 'config'>, o: RematchOptions): unknown {
  const config = session.config as object;
  const mine = () => ({ ...withoutStrategy(config), ...o.strategy });
  switch (session.modeId) {
    case checkoutDrill.id:
    case setupDrill.id:
      return { ...mine(), seed: o.seed };
    case oneTwentyOne.id:
      return mine();
    case finishDuel.id: {
      const c = config as FinishDuelConfig;
      return { ...mine(), seed: o.seed, firstThrow: c.firstThrow === 0 ? 1 : 0, opponent: c.opponent.name === o.even.name ? o.even : c.opponent };
    }
    case cricket.id:
    case x01.id: {
      const c = config as X01Config | CricketConfig;
      const n = c.players.length;
      return {
        ...(session.modeId === x01.id ? mine() : { ...withoutStrategy(config), ...o.scatter }),
        ...(c.bots && Object.keys(c.bots).length ? { seed: o.seed } : {}),
        ...(n > 1 ? { firstThrow: ((c.firstThrow ?? 0) + 1) % n } : {}),
      };
    }
    default:
      return config;
  }
}

type Stored = StoredSession & { readonly updatedAt: number; readonly finished: boolean };
const WEEK_MS = 7 * 86_400_000;

/** Unfinished sessions with a dart of yours in them, played in the last week and since `hiddenAt`; the last one played first. */
export function openSessions<S extends Stored>(rows: readonly S[], o: { readonly now: number; readonly hiddenAt?: number | undefined }): S[] {
  const since = Math.max(o.now - WEEK_MS, o.hiddenAt ?? 0);
  return rows
    .filter((s) => !s.finished && s.updatedAt > since && isReadableSession(s)
      && effectiveEvents(s.events as { type: string; bot?: boolean }[]).some((e) => !e.bot))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
