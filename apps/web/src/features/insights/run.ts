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

/** The sessions Insights needs, in the shape the worker takes (with `updatedAt`, so its session cache can work). */
export function insightSessions(rows: readonly { id: string; modeId: string; config: unknown; events: readonly unknown[]; createdAt: number; updatedAt: number; seat?: number }[]): InsightSession[] {
  return rows.map((r) => ({ id: r.id, modeId: r.modeId, config: r.config, events: r.events, createdAt: r.createdAt, updatedAt: r.updatedAt, seat: r.seat ?? 0 }));
}

/**
 * Phase 18: run Insights once in the background a few seconds after the app opens, so the worker's session cache
 * and leg engine are warm when you open the page. Only where there is a worker (never on the main thread).
 */
export function warmInsights(load: () => Promise<{ sessions: InsightSession[]; options: InsightOptions }>, delayMs = 4000): () => void {
  if (typeof Worker === 'undefined') return () => {};
  const t = setTimeout(() => { void load().then(({ sessions, options }) => runInsights(sessions, options)).catch(() => {}); }, delayMs);
  return () => clearTimeout(t);
}

