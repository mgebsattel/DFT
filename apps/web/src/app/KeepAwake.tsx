/** Keeps the screen on while you play (phase 34). `PlayArea` and the feedback between rounds render it. */
import { useEffect } from 'react';
import { useScorer, type Scorer } from './scorer';

/** Without a tap or a camera dart for this long, the screen may sleep again: a game left open shouldn't drain the battery. */
export const IDLE_MS = 15 * 60_000;

export function KeepAwake() {
  const { subscribe } = useScorer();
  useEffect(() => keepAwake(subscribe), [subscribe]);
  return null;
}

function keepAwake(subscribe: Scorer['subscribe']): (() => void) | undefined {
  // Missing in older browsers, and on pages opened over plain http.
  const api = (navigator as { wakeLock?: WakeLock }).wakeLock;
  if (!api) return undefined;
  let on = true;
  let asking = false;
  let lock: WakeLockSentinel | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;

  const drop = () => {
    const l = lock;
    lock = null;
    l?.release().catch(() => {});
  };
  const ask = async () => {
    if (lock || asking || document.visibilityState !== 'visible') return;
    asking = true;
    try {
      const l = await api.request('screen');
      lock = l;
      l.addEventListener('release', () => { if (lock === l) lock = null; }); // the system takes it back, e.g. in the background
      if (!on) drop();
    } catch { /* refused (low battery, or no tap yet): the next tap asks again */ }
    asking = false;
  };
  const active = () => {
    clearTimeout(idle);
    idle = setTimeout(drop, IDLE_MS);
    void ask();
  };
  const visible = () => { if (document.visibilityState === 'visible') active(); };

  active();
  document.addEventListener('visibilitychange', visible);
  // `pointerup` too: a press and drag on the board ends without a click.
  const taps = ['click', 'pointerup', 'keydown'] as const;
  for (const t of taps) document.addEventListener(t, active, true);
  const unsubscribe = subscribe(active);
  return () => {
    on = false;
    clearTimeout(idle);
    document.removeEventListener('visibilitychange', visible);
    for (const t of taps) document.removeEventListener(t, active, true);
    unsubscribe();
    drop();
  };
}
