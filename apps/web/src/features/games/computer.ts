/** Playing against the computer (X01 and the finish duel). */
import { useEffect } from 'react';
import type { Settings } from '@dft/storage';
import { gaussianModel, hitRates, legSolver, type OutRule, type ThrowModel } from '@dft/core';

/** The computer at your own level: your scatter's size, without its shape or your aim bias. */
export const evenOpponent = (s: Settings) => ({ name: 'Even', sigma: s.throwSpec ? Math.sqrt(s.throwSpec.sx * s.throwSpec.sy) : s.throwSigma });

/** "T20 13%, D16 11%" for a scatter. */
export function ratesText(sigma: number): string {
  const h = hitRates(gaussianModel(sigma));
  return `T20 ${Math.round(h.t20 * 100)}%, D16 ${Math.round(h.d16 * 100)}%`;
}

/**
 * Solve the leg engine up to `top` in small slices while a game opens, so the first hint or computer dart doesn't stall
 * the page (a cold solve to 501 takes up to ~1.5 s at beginner level). `key` changes with the game.
 */
export function useWarmLegEngine(key: unknown, top: number, outRule: OutRule, models: readonly (ThrowModel | undefined)[]) {
  useEffect(() => {
    const solvers = models.filter((m): m is ThrowModel => !!m).map((m) => legSolver(m, outRule));
    if (!key || !solvers.length) return;
    let n = 2;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      n = Math.min(top, n + 12);
      for (const s of solvers) s.visits(n);
      if (n < top) timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The computer throws its darts one at a time, so you can follow them. */
export function useComputerThrows(turn: boolean, events: number, throwDart: () => void) {
  useEffect(() => {
    if (!turn) return;
    const t = setTimeout(throwDart, 450);
    return () => clearTimeout(t);
  }, [turn, events]); // eslint-disable-line react-hooks/exhaustive-deps
}
