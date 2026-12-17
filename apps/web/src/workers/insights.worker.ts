/// <reference lib="webworker" />
import { computeInsights, type InsightOptions, type InsightSession } from '@dft/modes';

/** Insights replay every session and may solve the leg engine cold (seconds at beginner level): off the main thread. */
self.onmessage = (e: MessageEvent<{ id: number; sessions: InsightSession[]; options: InsightOptions }>) => {
  const { id, sessions, options } = e.data;
  try {
    self.postMessage({ id, result: computeInsights(sessions, options) });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
