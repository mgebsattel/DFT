/** What a stored session is called, and the page it opens on. */
import { MODE_REGISTRY, type CheckoutDrillConfig, type CricketConfig, type FinishDuelConfig, type SetupDrillConfig, type X01Config } from '@dft/modes';
import { describeConfig } from '../features/checkout-trainer/describe';
import { describeSetupConfig } from '../features/setup-trainer/describe';

/** Reads the config: check `isReadableSession` first. */
export function describeSession(r: { readonly modeId: string; readonly config: unknown }): string {
  switch (r.modeId) {
    case 'checkout-drill': return describeConfig(r.config as CheckoutDrillConfig);
    case 'setup-drill': return describeSetupConfig(r.config as SetupDrillConfig);
    case 'x01': {
      const c = r.config as X01Config;
      return `X01 ${c.startScore} · ${c.players.join(' v ')}`;
    }
    case 'cricket': {
      const { players } = r.config as CricketConfig;
      return players.length > 1 ? `Cricket · ${players.join(' v ')}` : 'Cricket';
    }
    case 'finish-duel': {
      const c = r.config as FinishDuelConfig;
      return `Finish duel · ${c.min === c.max ? c.min : `${c.min}–${c.max}`} · v Computer (${c.opponent.name})`;
    }
    default: return MODE_REGISTRY.find((m) => m.id === r.modeId)?.name ?? r.modeId;
  }
}

export const sessionPath = (modeId: string, id: string) => `${modeId === 'setup-drill' ? 'setup' : modeId === 'checkout-drill' ? 'session' : 'game'}/${id}`;

/** Where each mode starts: its own setup screen. */
export function modePath(id: string): string {
  if (id === 'checkout-drill') return 'train';
  if (id === 'setup-drill') return 'setup-train';
  return `play/${id}`;
}
