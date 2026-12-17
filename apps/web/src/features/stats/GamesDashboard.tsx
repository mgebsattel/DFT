import { useEffect, useState } from 'react';
import { aroundTheClock, bobs27, replay, scoring, scoringSummary, x01Stats, type AroundTheClockConfig, type Bobs27Config, type ScoringConfig, type X01Config, type X01Stats } from '@dft/modes';
import { useRepos } from '../../app/repos';

interface Data {
  x01: X01Stats | null;
  atcBest: number | null;
  bobsBest: number | null;
  /** Scoring trainer: best average of a session with 10+ visits, and the average over all its darts. */
  scoringBest: number | null;
  scoringAll: number | null;
}

const fmt = (v: number | null, digits = 1) => (v === null ? '–' : v.toFixed(digits));
const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);

/** X01 numbers and training-game bests (only for games that have been played). */
export function GamesDashboard() {
  const { sessions } = useRepos();
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    void sessions.list().then((rows) => {
      const x = rows.filter((r) => r.modeId === 'x01');
      // Full rounds only: a training-plan round on a few chosen doubles isn't comparable.
      const atc = rows.filter((r) => r.modeId === 'around-the-clock' && r.finished && !(r.config as AroundTheClockConfig).targets)
        .map((r) => replay(aroundTheClock, r.config as AroundTheClockConfig, r.events as never).darts);
      const bobs = rows.filter((r) => r.modeId === 'bobs-27' && r.finished)
        .map((r) => replay(bobs27, r.config as Bobs27Config, r.events as never).score);
      const sc = rows.filter((r) => r.modeId === 'scoring').map((r) => scoringSummary(replay(scoring, r.config as ScoringConfig, r.events as never)));
      const scDarts = sc.reduce((n, x) => n + x.darts, 0);
      const long = sc.filter((x) => x.rounds >= 10 && x.average !== null).map((x) => x.average!);
      setData({
        x01: x.length ? x01Stats(x.map((r) => ({ config: r.config as X01Config, events: r.events }))) : null,
        atcBest: atc.length ? Math.min(...atc) : null,
        bobsBest: bobs.length ? Math.max(...bobs) : null,
        scoringBest: long.length ? Math.max(...long) : null,
        scoringAll: scDarts ? (sc.reduce((n, x) => n + x.points, 0) / scDarts) * 3 : null,
      });
    });
  }, [sessions]);
  if (!data || (!data.x01 && data.atcBest === null && data.bobsBest === null && data.scoringAll === null)) return null;
  const x = data.x01;
  return (
    <>
      {x && x.darts > 0 && (
        <section aria-label="X01" className="dashboard">
          <h2>X01</h2>
          <div className="stats">
            <div><strong>{fmt(x.threeDartAverage)}</strong><span>3-dart average</span></div>
            <div><strong>{fmt(x.first9Average)}</strong><span>first 9 average</span></div>
            <div><strong>{pct(x.checkoutRate)}</strong><span>checkout %</span></div>
            <div><strong>{pct(x.doublesHitRate)}</strong><span>darts at a double that hit ({x.dartsAtDouble})</span></div>
            <div><strong>{x.highestCheckout ?? '–'}</strong><span>highest checkout</span></div>
            <div><strong>{x.legsWon}/{x.legsPlayed}</strong><span>legs won</span></div>
          </div>
        </section>
      )}
      {(data.atcBest !== null || data.bobsBest !== null || data.scoringAll !== null) && (
        <section aria-label="Training games" className="dashboard">
          <h2>Training games</h2>
          <div className="stats">
            {data.atcBest !== null && <div><strong>{data.atcBest}</strong><span>Around the Clock: fewest darts</span></div>}
            {data.bobsBest !== null && <div><strong>{data.bobsBest}</strong><span>Bob's 27: best score</span></div>}
            {data.scoringAll !== null && <div><strong>{fmt(data.scoringAll)}</strong><span>Scoring trainer: average</span></div>}
            {data.scoringBest !== null && <div><strong>{fmt(data.scoringBest)}</strong><span>Scoring trainer: best (10+ visits)</span></div>}
          </div>
        </section>
      )}
    </>
  );
}
