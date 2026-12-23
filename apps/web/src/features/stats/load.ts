import type { CheckoutDrillConfig, DrillEvent, DrillSessionData, FinishStat } from '@dft/modes';
import type { SessionRecord, Settings } from '@dft/storage';
import { runAnalysis } from '../../app/analysis';
import { insightSessions } from '../insights/run';

/** The checkout-drill sessions as replayable data (quiz answers and habits). */
export const drillSessions = (rows: readonly SessionRecord[]): DrillSessionData[] =>
  rows.filter((r) => r.modeId === 'checkout-drill').map((r) => ({ config: r.config as CheckoutDrillConfig, events: r.events as DrillEvent[] }));

/** Your finishes at the board from every mode, against your scatter. In a worker: it solves every finish. */
export const loadBoardFinishes = (rows: readonly SessionRecord[], s: Settings): Promise<Record<number, FinishStat>> =>
  runAnalysis('boardFinishStats', { sessions: insightSessions(rows), sigma: s.throwSigma, spec: s.throwSpec ?? null });
