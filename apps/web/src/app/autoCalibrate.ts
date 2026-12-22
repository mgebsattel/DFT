import { useEffect } from 'react';
import { MIN_CALIBRATION_DARTS, calibrateSkill, doubleRatios, doublesReport } from '@dft/modes';
import { gaussianModel, throwModelFor } from '@dft/core';
import type { Repositories, SessionRecord, Settings } from '@dft/storage';

/**
 * Keeps a calibrated skill ("From my darts") current: refits from every dart logged at the board when the app
 * opens and whenever the page changes, and stores the result if it moved.
 */
export async function refreshCalibration(repos: Repositories, rows?: readonly SessionRecord[]): Promise<boolean> {
  const s = await repos.settings.load();
  if (s.skillSource !== 'calibrated') return false;
  const fit = calibrateSkill(rows ?? await repos.sessions.list());
  if (fit.darts < MIN_CALIBRATION_DARTS) return false;
  const round = (v: number) => Math.round(v * 10) / 10;
  const spec = fit.spec ? { sx: round(fit.spec.sx), sy: round(fit.spec.sy), bx: round(fit.spec.bx), by: round(fit.spec.by) } : null;
  const sigma = round(fit.sigma);
  if (sigma === s.throwSigma && JSON.stringify(spec) === JSON.stringify(s.throwSpec)) return false;
  await repos.settings.update({ throwSigma: sigma, throwSpec: spec });
  return true;
}

/**
 * Keeps your measured doubles current (phase 15): ratios of your hit rate to what your plain scatter predicts,
 * stored in settings when they moved. Measured against the plain model, never against itself.
 */
export async function refreshDoubleRatios(repos: Repositories, rows?: readonly SessionRecord[]): Promise<boolean> {
  const s = await repos.settings.load();
  const model = throwModelFor({ throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) }) ?? gaussianModel(s.throwSigma);
  const ratios = doubleRatios(doublesReport(rows ?? await repos.sessions.list(), model));
  const next = Object.keys(ratios).length ? ratios : null;
  if (JSON.stringify(next) === JSON.stringify(s.doubleRatios ?? null)) return false;
  await repos.settings.update({ doubleRatios: next });
  return true;
}

/** What the refits depend on (every session's version, the scatter settings) and the doubles they stored. */
function fingerprint(rows: readonly SessionRecord[], s: Settings): string {
  let sum = 0, last = 0;
  for (const r of rows) { sum = (sum + r.updatedAt) % 1e15; if (r.updatedAt > last) last = r.updatedAt; }
  return `${rows.length}|${last}|${sum}|${s.skillSource}|${s.throwSigma}|${JSON.stringify(s.throwSpec ?? null)}|${JSON.stringify(s.doubleRatios ?? null)}`;
}
const lastRefit = new WeakMap<Repositories, string>();

/**
 * Both refits (phase 18): skipped when no session and no scatter setting changed since the last run for these
 * repositories (one per profile), so page changes cost one list of sessions instead of a refit.
 */
export async function refreshAll(repos: Repositories): Promise<'refitted' | 'unchanged'> {
  const rows = await repos.sessions.list();
  if (lastRefit.get(repos) === fingerprint(rows, await repos.settings.load())) return 'unchanged';
  await refreshCalibration(repos, rows);
  await refreshDoubleRatios(repos, rows);
  // The refits may have saved new settings: remember the state they left.
  lastRefit.set(repos, fingerprint(rows, await repos.settings.load()));
  return 'refitted';
}

export function useAutoCalibration(repos: Repositories, page: string) {
  useEffect(() => {
    // Not during a game: settings stay put while a session is being played.
    if (page === 'game' || page === 'session' || page === 'setup') return;
    refreshAll(repos).catch((e: unknown) => console.error('Refitting your scatter failed', e));
  }, [repos, page]);
}
