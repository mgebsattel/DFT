import { useEffect, useState } from 'react';
import type { Insights as InsightsData, LegShape, PressureSide } from '@dft/modes';
import { insightSessions, runInsights } from './run';
import { PracticeButton } from '../../components/Practice';
import { ThrowReport } from '../../components/ThrowReport';
import { ChoiceSummaryView } from '../../components/ChoiceSummary';
import { useSettings } from '../../app/profile';
import { useRepos } from '../../app/repos';
import { useProfiles } from '../../app/profiles';

const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
const num = (v: number | null, d = 1) => (v === null ? '–' : v.toFixed(d));
const mm = (v: number) => `${Math.abs(v).toFixed(1)} mm`;

/** What your darts say about your game, judged against a player with your scatter. */
export function Insights() {
  const repos = useRepos();
  const { active } = useProfiles();
  const [settings] = useSettings();
  const [data, setData] = useState<InsightsData | null>(null);

  useEffect(() => {
    if (!settings) return;
    let live = true;
    void repos.sessions.list()
      .then((rows) => runInsights(insightSessions(rows), { sigma: settings.throwSigma, spec: settings.throwSpec }))
      .then((d) => { if (live) setData(d); });
    return () => { live = false; };
  }, [repos, settings]);

  return (
    <div className="page insights-page">
      <div className="row spread">
        <h1>Insights</h1>
        <a href="#/stats" className="small">Numbers →</a>
      </div>
      {!data ? <p className="muted" role="status">Calculating…</p> : data.sessions === 0 ? (
        <p className="muted">No sessions for {active.name} yet. Play drills or X01 and insights about your game show up here.</p>
      ) : <Body d={data} />}
    </div>
  );
}

function Body({ d }: { d: InsightsData }) {
  return (
    <>
      <p className="muted">
        Scatter {d.level.sigma.toFixed(1)} mm: {d.level.description}. Everything below compares you with a player of exactly that
        accuracy, so it shows what is better or worse than your scatter explains. {d.sessions} sessions, {d.aimedDarts} darts with a known aim.
      </p>

      <section aria-label="What to practise" className="card">
        <h2>What to practise</h2>
        {d.suggestions.length === 0 ? <p className="muted">Nothing stands out yet. Suggestions appear as soon as the data shows a clear weakness.</p> : (
          <ul className="suggestions">
            {d.suggestions.map((s) => (
              <li key={s.text}>
                <div>
                  <strong>{s.text}</strong>
                  <span className="muted small">{s.why}{s.practice && ` ${s.practice.title}: ${s.practice.size}.`}</span>
                </div>
                {s.practice
                  ? <PracticeButton practice={s.practice} label={`Start: ${s.text}`}>Start</PracticeButton>
                  : <a className="small" href={`#/${s.route}`}>Open</a>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Choices and throwing" className="card">
        <h2>Choices and throwing</h2>
        {d.decisions ? (
          <>
            <p>
              Your choices in route and set-up quizzes cost <strong>{d.decisions.visitsLost.toFixed(2)} visits</strong> each on average
              ({d.decisions.count} decisions; checkouts {d.decisions.checkout.visitsLost.toFixed(2)}, set-ups {d.decisions.setup.visitsLost.toFixed(2)}).
            </p>
            {d.decisions.worst.length > 0 && (
              <table className="mini">
                <thead><tr><th>From</th><th>You chose</th><th>Best</th><th>Visits lost</th></tr></thead>
                <tbody>{d.decisions.worst.map((w, i) => (
                  <tr key={i}><td>{w.score}</td><td>{w.chosen.join(' ')}</td><td>{w.best.join(' ')}</td><td>{w.lost.toFixed(2)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </>
        ) : !d.aimChoices && <p className="muted">Play route or set-up quizzes, or X01 with your aims entered, to see what your choices cost.</p>}
        {d.aimChoices && (
          <div aria-label="Aims in X01">
            <h3>Your aims in X01</h3>
            <ChoiceSummaryView sum={d.aimChoices} />
          </div>
        )}
        {d.legs ? <Legs legs={d.legs} /> : <p className="muted">Finish X01 legs to compare your legs with a player of your scatter.</p>}
      </section>

      <section aria-label="Targets" className="card">
        <h2>Doubles and trebles</h2>
        {d.targets.length === 0 ? <p className="muted">Throw at the board in drills (board mode) or X01 with hints to see your hit rates.</p> : (
          <table className="mini">
            <thead><tr><th>Target</th><th>Darts</th><th>You</th><th>Your scatter</th><th></th></tr></thead>
            <tbody>{d.targets.slice(0, 14).map((t) => (
              <tr key={t.aim} className={t.verdict === 'better' ? 'good' : t.verdict === 'worse' ? 'bad' : ''}>
                <td>{t.aim}</td><td>{t.darts}</td><td>{pct(t.rate)}</td><td>{pct(t.expected)}</td><td>{t.verdict}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>

      <section aria-label="Finishing" className="card">
        <h2>Finishing</h2>
        <table className="mini">
          <thead><tr><th>Start of visit</th><th>Visits</th><th>Checked out</th></tr></thead>
          <tbody>{d.finishing.ranges.map((r) => <tr key={r.label}><td>{r.label}</td><td>{r.visits}</td><td>{pct(r.rate)}</td></tr>)}</tbody>
        </table>
        <p className="muted small">
          Every finish you threw at the board: trainer, X01, 121 and duels. In X01, darts at a double per checkout: {num(d.finishing.dartsPerCheckout)} · bogey leaves: {d.finishing.bogeyLeaves}
          {d.finishing.bogeyRate !== null ? ` (${pct(d.finishing.bogeyRate)} of visits that ended on 170 or less)` : ''}
        </p>
      </section>

      {d.landings.length > 0 && <ThrowReport landings={d.landings} />}

      <section aria-label="Misses" className="card">
        <h2>How you miss</h2>
        {d.misses ? (
          <>
            <p>
              From {d.misses.positioned} darts tapped on the board: your scatter is {d.misses.spec.sx.toFixed(1)} mm sideways and {d.misses.spec.sy.toFixed(1)} mm up/down
              {d.misses.axis === 'vertical' ? ' — mostly up and down, which usually comes from release and follow-through.'
                : d.misses.axis === 'sideways' ? ' — mostly sideways, which usually comes from stance or the line of the arm.' : ', about round.'}
              {' '}On average you land {Math.abs(d.misses.spec.by) < 1 && Math.abs(d.misses.spec.bx) < 1 ? 'on the aim point'
                : [Math.abs(d.misses.spec.by) >= 1 ? `${mm(d.misses.spec.by)} ${d.misses.spec.by < 0 ? 'low' : 'high'}` : '', Math.abs(d.misses.spec.bx) >= 1 ? `${mm(d.misses.spec.bx)} ${d.misses.spec.bx < 0 ? 'left' : 'right'}` : ''].filter(Boolean).join(', ')}.
            </p>
            {d.misses.perTarget.length > 0 && (
              <p className="muted small">{d.misses.perTarget.map((t) => `${t.aim}: ${t.by < 0 ? '↓' : '↑'}${mm(t.by)} ${t.bx < 0 ? '←' : '→'}${mm(t.bx)} (${t.n})`).join(' · ')}</p>
            )}
          </>
        ) : <p className="muted">Use the dartboard input (Board) for 30+ darts to see the shape of your scatter and where you miss.</p>}
        {d.byDart && <p className="muted small">Hit rate by dart of the visit: {d.byDart.map(pct).join(' · ')}</p>}
        {d.warmup && <p className="muted small">First 9 darts of a session: {pct(d.warmup.firstRate)} on target, afterwards {pct(d.warmup.restRate)} ({d.warmup.sessions} sessions).</p>}
      </section>

      <section aria-label="Pressure" className="card">
        <h2>Under pressure</h2>
        {d.pressure ? (
          <table className="mini">
            <thead><tr><th></th><th>Visits</th><th>Average</th><th>Checkout</th></tr></thead>
            <tbody>
              <PressureRow name="Opponent on a finish or deciding leg" s={d.pressure} />
              <PressureRow name="Otherwise" s={d.pressure.normal} />
            </tbody>
          </table>
        ) : <p className="muted">Play X01 against someone (a profile, guest or the computer) to see how you play when it matters.</p>}
      </section>

      <section aria-label="Trend" className="card">
        <h2>Week by week</h2>
        <p className="small"><a href="#/trends">See it as charts →</a></p>
        {d.trend.length < 2 ? <p className="muted">Trends show up after two weeks with darts.</p> : (
          <table className="mini">
            <thead><tr><th>Week of</th><th>Darts</th><th>X01 avg</th><th>On target</th><th>Doubles</th></tr></thead>
            <tbody>{d.trend.map((t) => (
              <tr key={t.week}><td>{new Date(t.week).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td><td>{t.darts}</td><td>{num(t.average)}</td><td>{pct(t.hitRate)}</td><td>{pct(t.doublesRate)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

function Legs({ legs }: { legs: { startScore: number; won: number; played: number; yours: LegShape; expected: LegShape } }) {
  const row = (name: string, k: keyof LegShape) => {
    const diff = legs.yours[k] - legs.expected[k];
    return <tr><td>{name}</td><td>{legs.yours[k].toFixed(1)}</td><td>{legs.expected[k].toFixed(1)}</td><td className={diff > 1 ? 'bad' : diff < -1 ? 'good' : ''}>{diff > 0 ? '+' : ''}{diff.toFixed(1)}</td></tr>;
  };
  return (
    <>
      <p>
        Your {legs.startScore} legs ({legs.won} won of {legs.played}) compared with a player of your scatter who always aims at the best target.
        Extra darts here come from choices, consistency or nerves, not from your scatter.
      </p>
      <table className="mini" aria-label="Legs">
        <thead><tr><th>Darts per leg</th><th>You</th><th>Your scatter</th><th>Difference</th></tr></thead>
        <tbody>{row('Scoring (above 170)', 'scoringDarts')}{row('Finishing (170 and less)', 'finishingDarts')}{row('Whole leg', 'dartsPerLeg')}</tbody>
      </table>
    </>
  );
}

function PressureRow({ name, s }: { name: string; s: PressureSide }) {
  return <tr><td>{name}</td><td>{s.visits}</td><td>{num(s.average)}</td><td>{pct(s.checkoutRate)}</td></tr>;
}
