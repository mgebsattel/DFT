import { computeInsights, type InsightOptions, type InsightSession, type Insights } from '@dft/modes';

let worker: Worker | null = null;
let nextId = 1;

/** Compute insights in a Web Worker where there is one (the browser), else right here (tests). */
export function runInsights(sessions: InsightSession[], options: InsightOptions): Promise<Insights> {
  if (typeof Worker === 'undefined') {
    return new Promise((resolve) => setTimeout(() => resolve(computeInsights(sessions, options)), 0));
  }
  worker ??= new Worker(new URL('../../workers/insights.worker.ts', import.meta.url), { type: 'module' });
  const id = nextId++;
  const w = worker;
  return new Promise((resolve, reject) => {
    const on = (e: MessageEvent<{ id: number; result?: Insights; error?: string }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', on);
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result!);
    };
    w.addEventListener('message', on);
    w.postMessage({ id, sessions, options });
  });
}
