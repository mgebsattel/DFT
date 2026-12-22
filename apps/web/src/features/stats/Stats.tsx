import { useMemo } from 'react';
import { bestRoute, canFinish, finishPool, label } from '@dft/core';
import { deviations, finishStats, smoothedRate, weakestFinishes, weakestOnlyWeights, type CheckoutDrillConfig } from '@dft/modes';
import { DEFAULT_SETTINGS } from '@dft/storage';
import { RouteChips } from '../../components/RouteChips';
import { profileFromSettings, useSettings } from '../../app/profile';
import { useRepos } from '../../app/repos';
import { navigate } from '../../app/router';
import { startDrill } from '../checkout-trainer/start';
import { useDrillSessions } from './load';
import { GamesDashboard } from './GamesDashboard';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Successes can be fractional (quiz credit for close routes): one decimal only when needed. */
const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function Stats() {
  const repos = useRepos();
  const sessions = useDrillSessions();
  const [settings] = useSettings();
  const stats = useMemo(() => (sessions ? finishStats(sessions) : null), [sessions]);
  const habits = useMemo(() => (sessions ? deviations(sessions) : []), [sessions]);
  const opts = { outRule: 'double' as const, profile: profileFromSettings(settings ?? DEFAULT_SETTINGS) };

  if (!stats) return <div className="page"><p className="muted">Loading…</p></div>;
  const played = Object.values(stats);
  if (played.length === 0) {
    return (
      <div className="page stats-page">
        <InsightsLink />
        <GamesDashboard />
        <h1>Your finishes</h1>
        <div className="empty">
          <p className="muted">No finishes played yet. Your success per finish, your weakest finishes and your habits show up here.</p>
          <button className="primary" onClick={() => navigate('train')}>Start training</button>
        </div>
      </div>
    );
  }

  const weakest = weakestFinishes(stats, { limit: 8 });
  const total = played.reduce((t, s) => ({ a: t.a + s.attempts, ok: t.ok + s.successes }), { a: 0, ok: 0 });

  async function trainWeakest() {
    const last = (settings?.lastDrillConfig ?? null) as CheckoutDrillConfig | null;
    const pool = finishPool({ min: 2, max: 170 });
    await startDrill(repos, {
      source: { kind: 'weighted', min: 2, max: 170, excludeBogeys: true, weights: weakestOnlyWeights(stats!, pool, weakest.length) },
      style: last?.style ?? 'quiz',
      dartsPerVisit: 3,
      outRule: 'double',
      rounds: 10,
    }, false);
  }

  return (
    <div className="page stats-page">
      <InsightsLink />
      <GamesDashboard />
      <h1>Your finishes</h1>
      <p className="muted">{played.length} different finishes · {points(total.ok)}/{total.a} right ({pct(total.ok / total.a)})</p>

      <section aria-label="Weakest finishes">
        <h2>Weakest finishes</h2>
        <ul className="weak-list">
          {weakest.map((s) => (
            <li key={s.score}>
              <a href={`#/explore/${s.score}`} className="weak-score">{s.score}</a>
              <span className="weak-rate">{points(s.successes)}/{s.attempts}</span>
              <span className="meter wide"><span style={{ width: pct(s.rate) }} /></span>
              <RouteChips route={bestRoute(s.score, 3, opts)?.map(label) ?? null} size="sm" />
            </li>
          ))}
        </ul>
        <button className="primary" onClick={() => void trainWeakest()}>Train weakest finishes</button>
        <p className="muted small">10 rounds from the finishes above; the weakest come up most often.</p>
      </section>

      <section aria-label="Your habits">
        <h2>Your habits</h2>
        {habits.length === 0 ? (
          <p className="muted small">Where your quiz answers differ from the recommendation will show up here.</p>
        ) : (
          <ul className="habits">
            {habits.slice(0, 6).map((h) => (
              <li key={h.key}>
                <span className="habit-count">{h.count}×</span>
                <span>
                  {h.text}
                  <span className="muted small"> · {[...new Set(h.scores)].slice(-6).map((n, i) => (
                    <a key={n} href={`#/explore/${n}`}>{i ? ', ' : ''}{n}</a>
                  ))}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="All finishes">
        <h2>All finishes</h2>
        <div className="heat" role="list">
          {Array.from({ length: 169 }, (_, i) => i + 2).map((n) => {
            const s = stats[n];
            const bogey = !canFinish(n, 3);
            const hue = s ? Math.round(smoothedRate(s) * 120) : null; // red → green
            return (
              <a
                key={n}
                role="listitem"
                href={bogey ? undefined : `#/explore/${n}`}
                className={`heat-cell ${bogey ? 'bogey' : ''} ${s ? '' : 'unplayed'}`}
                style={hue !== null ? { background: `hsl(${hue} 45% 32%)` } : undefined}
                title={s ? `${n}: ${points(s.successes)}/${s.attempts}` : bogey ? `${n}: no checkout` : `${n}: not played`}
              >
                {n}
              </a>
            );
          })}
        </div>
        <p className="muted small">Colour = success rate (red weak, green strong); grey = not played yet; faded = no checkout.</p>
      </section>
    </div>
  );
}

function InsightsLink() {
  return (
    <>
      <a className="insights-link card" href="#/insights">
        <strong>Insights →</strong>
        <span className="muted small">What your darts say about your game: weak doubles, costly choices, how you miss, pressure.</span>
      </a>
      <a className="insights-link card" href="#/trends">
        <strong>Trends →</strong>
        <span className="muted small">Week by week: training days, scoring average, doubles, checkouts and your 121 high, with your goals drawn in.</span>
      </a>
      <a className="insights-link card" href="#/board">
        <strong>Your board →</strong>
        <span className="muted small">Where your darts land at each target: your average miss and your spread, by period and mode.</span>
      </a>
      <a className="insights-link card" href="#/visits">
        <strong>Visits and darts →</strong>
        <span className="muted small">How your scoring visits spread (26, 41, 60, 100+), and whether your third dart holds up.</span>
      </a>
      <a className="insights-link card" href="#/curve">
        <strong>Session curve →</strong>
        <span className="muted small">How your darts hold up through a practice: warm-up, tiredness and a session length that suits you.</span>
      </a>
      <a className="insights-link card" href="#/aim">
        <strong>Where to aim →</strong>
        <span className="muted small">The board coloured by what each spot is worth with your scatter: for points, or for any finish.</span>
      </a>
      <a className="insights-link card" href="#/compare">
        <strong>Compare two periods →</strong>
        <span className="muted small">Is your training working? Last month against the one before, with whether each change is more than chance.</span>
      </a>
      <a className="insights-link card" href="#/finishes">
        <strong>Finish map →</strong>
        <span className="muted small">Every finish 2–170: where you check out better or worse than your scatter predicts. Tap to practise.</span>
      </a>
    </>
  );
}
