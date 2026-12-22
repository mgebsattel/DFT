/**
 * Slow analyses in Web Workers (phase 32; Insights since phase 7). Insights has a worker of its own, because its first
 * run takes seconds; the quick ones (finish map, strategy preview) share a second one, so they never wait for it.
 */
import { TASKS, type TaskArgs, type TaskName, type TaskResult } from '../workers/tasks';

interface Lane {
  readonly worker: Worker;
  readonly waiting: Map<number, { resolve(v: never): void; reject(e: Error): void }>;
}
const lanes = new Map<string, Lane>();
let nextId = 1;

function laneFor(name: string): Lane {
  const open = lanes.get(name);
  if (open) return open;
  const worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module' });
  const lane: Lane = { worker, waiting: new Map() };
  worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const w = lane.waiting.get(e.data.id);
    lane.waiting.delete(e.data.id);
    if (e.data.error !== undefined) w?.reject(new Error(e.data.error));
    else w?.resolve(e.data.result as never);
  };
  // The worker itself failed (e.g. its file could not be loaded): tell everyone waiting, and start a new one next time.
  worker.onerror = (e) => {
    lanes.delete(name);
    worker.terminate();
    for (const w of lane.waiting.values()) w.reject(new Error(e.message || 'The analysis could not be started'));
    lane.waiting.clear();
  };
  lanes.set(name, lane);
  return lane;
}

/** Runs an analysis in a worker where there is one (the browser), else right here (tests). */
export function runAnalysis<K extends TaskName>(task: K, args: TaskArgs<K>): Promise<TaskResult<K>> {
  return new Promise((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      setTimeout(() => {
        try { resolve((TASKS[task] as (a: TaskArgs<K>) => TaskResult<K>)(args)); } catch (e) { reject(e as Error); }
      }, 0);
      return;
    }
    const lane = laneFor(task === 'insights' ? 'insights' : 'quick');
    const id = nextId++;
    lane.waiting.set(id, { resolve, reject });
    lane.worker.postMessage({ id, task, args });
  });
}
