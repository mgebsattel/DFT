/// <reference lib="webworker" />
import { TASKS, type TaskName } from './tasks';

/** Runs one analysis per message, off the main thread: they replay every session or solve an engine cold (seconds at worst). */
self.onmessage = (e: MessageEvent<{ id: number; task: TaskName; args: never }>) => {
  const { id, task, args } = e.data;
  try {
    self.postMessage({ id, result: TASKS[task](args) });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
