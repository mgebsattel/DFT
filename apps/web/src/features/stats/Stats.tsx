import { useEffect, useMemo, useState } from 'react';
import { bestRoute, canFinish, finishPool, label } from '@dft/core';
import { deviations, finishStats, smoothedRate, weakestFinishes, weakestOnlyWeights, type FinishStat } from '@dft/modes';
import { DEFAULT_SETTINGS } from '@dft/storage';
import { RouteChips } from '../../components/RouteChips';
import { profileFromSettings, useSettings } from '../../app/profile';
import { useRepos } from '../../app/repos';
import { navigate } from '../../app/router';
import { startPractice } from '../../app/practice';
import { Segmented } from '../checkout-trainer/TrainerSetup';
import { useSessions } from '../../app/progress';
import { drillSessions, loadBoardFinishes } from './load';
import { AchievementsBlock } from '../achievements/Achievements';
import { GamesDashboard } from './GamesDashboard';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Successes can be fractional (quiz credit for close routes): one decimal only when needed. */
const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function Stats() {
  const repos = useRepos();
  const rows = useSessions();
  const sessions = useMemo(() => (rows ? drillSessions(rows) : null), [rows]);
  const [settings] = useSettings();
  // Thrown at the board and quiz answers are kept apart: knowing a route isn't checking it out.
  const [view, setView] = useState<'board' | 'quiz'>('board');
  // At the board every game counts (phase 36), judged against your scatter.
  const [board, setBoard] = useState<Record<number, FinishStat> | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    if (!rows || !settings) return;
    let live = true;
    loadBoardFinishes(rows, settings).then((b) => { if (live) setBoard(b); }, (e: Error) => { if (live) setError(e); });
    return () => { live = false; };
  }, [rows, settings?.throwSigma, JSON.stringify(settings?.throwSpec ?? null)]); // eslint-disable-line react-hooks/exhaustive-deps
  const both = useMemo(() => (sessions && board ? { board, quiz: finishStats(sessions, { style: 'quiz' }) } : null), [sessions, board]);
  const stats = both?.[view] ?? null;
  const habits = useMemo(() => (sessions ? deviations(sessions) : []), [sessions]);
  const opts = { outRule: 'double' as const, profile: profileFromSettings(settings ?? DEFAULT_SETTINGS) };

  if (error) throw error; // shown by the page's ErrorBoundary
  if (!stats || !both) return <div className="page"><p className="muted">Loading…</p></div>;
  const played = Object.values(stats);
  if (Object.keys(both.board).length + Object.keys(both.quiz).length === 0) {
    return (
      <div className="page stats-page">
        <AchievementsBlock />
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
    const pool = finishPool({ min: 2, max: 170 });
    // Double out, like the numbers on this page: otherwise the practice wouldn't count here.
    await startPractice(repos, { modeId: 'checkout-drill', config: {
      source: { kind: 'weighted', min: 2, max: 170, excludeBogeys: true, weights: weakestOnlyWeights(stats!, pool, weakest.length) },
      style: view, dartsPerVisit: 3, outRule: 'double', rounds: 10,
    } });
  }

  return (
    <div className="page stats-page">
      <AchievementsBlock />
      <InsightsLink />
      <GamesDashboard />
      <h1>Your finishes</h1>
      <div className="trend-filters">
        <Segmented
          value={view}
          options={[['board', `At the board (${Object.keys(both.board).length})`], ['quiz', `Quiz (${Object.keys(both.quiz).length})`]]}
          onChange={(v) => setView(v as 'board' | 'quiz')}
        />
      </div>
      <div className="split">
      <div>
      {played.length === 0 ? (
        <p className="muted">{view === 'board'
          ? 'No finishes thrown at the board yet: quiz answers and simulated checkouts don\'t count here. Play X01, 121, a finish duel or the checkout trainer at the board and they show up here.'
          : 'No quiz answers yet.'}</p>
      ) : (
        <>
      {view === 'board' && <p className="muted small">From every game: the checkout trainer, X01, 121 and finish duels.</p>}
      <p className="muted">{played.length} different finishes · {points(total.ok)}/{total.a} {view === 'board' ? 'checked out' : 'right'} ({pct(total.ok / total.a)})</p>

      <section aria-label="Weakest finishes">
        <h2>Weakest finishes</h2>
        {weakest.length === 0 ? (
          <p className="muted small">None: you check out every finish you played at least as often as a player with your scatter.</p>
        ) : (<>
        <ul className="weak-list">
          {weakest.map((s) => (
            <li key={s.score}>
              <a href={`#/explore/${s.score}`} className="weak-score">{s.score}</a>
              <span className="weak-rate">{points(s.successes)}/{s.attempts}</span>
              {s.expected !== undefined && <span className="muted small">your scatter: {pct(s.expected)}</span>}
              <span className="meter wide"><span style={{ width: pct(s.rate) }} /></span>
              <RouteChips route={bestRoute(s.score, 3, opts)?.map(label) ?? null} size="sm" />
            </li>
          ))}
        </ul>
        <button className="primary" onClick={() => void trainWeakest()}>Train weakest finishes</button>
        <p className="muted small">10 rounds from the finishes above {view === 'board' ? 'at the board' : 'as a quiz'}; the weakest come up most often.{view === 'board' && ' Weak means below what your scatter predicts.'}</p>
        </>)}
      </section>

        </>
      )}
      </div>

      <div>
      <section aria-label="All finishes">
        <h2>All finishes</h2>
        <div className="heat" role="list">
          {Array.from({ length: 169 }, (_, i) => i + 2).map((n) => {
            const s = stats[n];
            const bogey = !canFinish(n, 3);
            // Red → green. Quiz: how often you're right. Board: your checkouts against what your scatter predicts (yellow = as predicted).
            const due = s?.expected === undefined ? 0 : s.attempts * s.expected;
            const hue = !s ? null : Math.round(120 * (s.expected === undefined ? smoothedRate(s) : Math.min(1, (s.successes + 1) / (due + 1) / 2)));
            return (
              <a
                key={n}
                role="listitem"
                href={bogey ? undefined : `#/explore/${n}`}
                className={`heat-cell ${bogey ? 'bogey' : ''} ${s ? '' : 'unplayed'}`}
                style={hue !== null ? { background: `hsl(${hue} 45% 32%)` } : undefined}
                title={s ? `${n}: ${points(s.successes)}/${s.attempts}` : bogey ? `${n}: no checkout` : `${n}: ${view === 'board' ? 'not thrown yet' : 'not asked yet'}`}
              >
                {n}
              </a>
            );
          })}
        </div>
        <p className="muted small">Colour = {view === 'board' ? 'your checkouts against what your scatter predicts (red below, yellow as predicted, green above)' : 'quiz score (red weak, green strong)'}; grey = {view === 'board' ? 'not thrown yet' : 'not asked yet'}; faded = no checkout.</p>
      </section>

      <section aria-label="Your habits">
        <h2>Your habits</h2>
        {habits.length === 0 ? (
          <p className="muted small">Where your quiz answers differ from the recommendation will show up here.</p>
        ) : (
          <>
          <p className="muted small">From your quiz answers.</p>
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
          </>
        )}
      </section>
      </div>
      </div>
    </div>
  );
}

function InsightsLink() {
  return (
    <div className="link-grid">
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
      <a className="insights-link card" href="#/legs">
        <strong>Your legs →</strong>
        <span className="muted small">X01: your first 9 against the rest of the leg, and how many darts you need at the double, over time.</span>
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
      <a className="insights-link card" href="#/doubles">
        <strong>Your doubles →</strong>
        <span className="muted small">How often you hit each double and how you miss it, from every mode. Tap one to practise it.</span>
      </a>
      <a className="insights-link card" href="#/goals">
        <strong>Goals →</strong>
        <span className="muted small">What you want to reach, and how far you are.</span>
      </a>
      <a className="insights-link card" href="#/finishes">
        <strong>Finish map →</strong>
        <span className="muted small">Every finish 2–170: where you check out better or worse than your scatter predicts. Tap to practise.</span>
      </a>
    </div>
  );
}
