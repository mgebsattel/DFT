import { useEffect, useState } from 'react';
import { personalBests, x01Stats, type PersonalBest, type X01Config, type X01Stats } from '@dft/modes';
import { useRepos } from '../../app/repos';
import { fmtBest } from '../../components/NewBests';

interface Data {
  x01: X01Stats | null;
  bests: PersonalBest[];
}

const fmt = (v: number | null, digits = 1) => (v === null ? '–' : v.toFixed(digits));
const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** X01 numbers and your personal bests (only for games that have been played). */
export function GamesDashboard() {
  const { sessions } = useRepos();
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    void sessions.list().then((rows) => {
      const x = rows.filter((r) => r.modeId === 'x01');
      setData({
        x01: x.length ? x01Stats(x.map((r) => ({ config: r.config as X01Config, events: r.events, ...(r.seat !== undefined ? { seat: r.seat } : {}) }))) : null,
        bests: personalBests(rows),
      });
    });
  }, [sessions]);
  if (!data || (!data.x01 && !data.bests.length)) return null;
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
      {data.bests.length > 0 && (
        <section aria-label="Personal bests" className="dashboard">
          <h2>Personal bests</h2>
          <ul className="bests">
            {data.bests.map((b) => (
              <li key={b.key}>
                <span>{b.label}</span>
                <a href={`#/game/${b.sessionId}`}><strong>{fmtBest(b.value)}</strong></a>
                <span className="muted small">{date(b.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
