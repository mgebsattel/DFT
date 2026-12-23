import { strategyPreview, throwModelFor, type StrategyPreview, type StrategyPreviewInput, type ThrowSpec } from '@dft/core';
import { boardFinishStats, computeInsights, finishMap, type FinishCell, type FinishStat, type InsightOptions, type Insights, type InsightSession, type StoredSession } from '@dft/modes';

/** The analyses too slow for the main thread. Arguments and results are plain data (they are posted to a worker). */
export interface Tasks {
  insights(a: { sessions: readonly InsightSession[]; options: InsightOptions }): Insights;
  finishMap(a: { sessions: readonly StoredSession[]; sigma: number; spec: ThrowSpec | null }): FinishCell[];
  boardFinishStats(a: { sessions: readonly StoredSession[]; sigma: number; spec: ThrowSpec | null }): Record<number, FinishStat>;
  strategyPreview(a: StrategyPreviewInput): StrategyPreview;
}

export const TASKS: Tasks = {
  insights: ({ sessions, options }) => computeInsights(sessions, options),
  finishMap: ({ sessions, sigma, spec }) => finishMap(sessions, throwModelFor({ throwSigma: sigma, throwSpec: spec })!),
  boardFinishStats: ({ sessions, sigma, spec }) => boardFinishStats(sessions, throwModelFor({ throwSigma: sigma, throwSpec: spec })!),
  strategyPreview,
};

export type TaskName = keyof Tasks;
export type TaskArgs<K extends TaskName> = Parameters<Tasks[K]>[0];
export type TaskResult<K extends TaskName> = ReturnType<Tasks[K]>;
