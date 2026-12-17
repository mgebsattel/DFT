import { useEffect } from 'react';
import { MIN_CALIBRATION_DARTS, calibrateSkill, doubleRatios, doublesReport } from '@dft/modes';
import { gaussianModel, throwModelFor } from '@dft/core';
import type { Repositories } from '@dft/storage';

/**
 * Keeps a calibrated skill ("From my darts") current: refits from every dart logged at the board when the app
 * opens and whenever the page changes, and stores the result if it moved.
 */
export async function refreshCalibration(repos: Repositories): Promise<boolean> {
  const s = await repos.settings.load();
  if (s.skillSource !== 'calibrated') return false;
  const fit = calibrateSkill(await repos.sessions.list());
  if (fit.darts < MIN_CALIBRATION_DARTS) return false;
  const round = (v: number) => Math.round(v * 10) / 10;
  const spec = fit.spec ? { sx: round(fit.spec.sx), sy: round(fit.spec.sy), bx: round(fit.spec.bx), by: round(fit.spec.by) } : null;
  const sigma = round(fit.sigma);
  if (sigma === s.throwSigma && JSON.stringify(spec) === JSON.stringify(s.throwSpec)) return false;
  await repos.settings.save({ ...s, throwSigma: sigma, throwSpec: spec });
  return true;
}

/**
 * Keeps your measured doubles current (phase 15): ratios of your hit rate to what your plain scatter predicts,
 * stored in settings when they moved. Measured against the plain model, never against itself.
 */
export async function refreshDoubleRatios(repos: Repositories): Promise<boolean> {
  const s = await repos.settings.load();
  const model = throwModelFor({ throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) }) ?? gaussianModel(s.throwSigma);
  const ratios = doubleRatios(doublesReport(await repos.sessions.list(), model));
  const next = Object.keys(ratios).length ? ratios : null;
  if (JSON.stringify(next) === JSON.stringify(s.doubleRatios ?? null)) return false;
  await repos.settings.save({ ...s, doubleRatios: next });
  return true;
}

export function useAutoCalibration(repos: Repositories, page: string) {
  useEffect(() => {
    // Not during a game: settings stay put while a session is being played.
    if (page === 'game' || page === 'session' || page === 'setup') return;
    void refreshCalibration(repos).then(() => refreshDoubleRatios(repos));
  }, [repos, page]);
}
