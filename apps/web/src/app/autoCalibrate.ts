import { useEffect } from 'react';
import { MIN_CALIBRATION_DARTS, calibrateSkill } from '@dft/modes';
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

export function useAutoCalibration(repos: Repositories, page: string) {
  useEffect(() => {
    // Not during a game: settings stay put while a session is being played.
    if (page === 'game' || page === 'session' || page === 'setup') return;
    void refreshCalibration(repos);
  }, [repos, page]);
}
