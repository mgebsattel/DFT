import { PracticeCard } from '../../components/Practice';
import { useMemo } from 'react';
import { LEG_MIN_LEGS, legReport, type First9Report, type LegDoublesReport } from '@dft/modes';
import { dayOf, useSessions } from '../../app/progress';

const avg = (v: number | null) => (v === null ? '–' : v.toFixed(1));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekLabel = (week: string) => `${Number(week.slice(8, 10))} ${MONTHS[Number(week.slice(5, 7)) - 1]}`;
/** Weeks shown in the trend table (the most recent ones with legs won). */
const WEEKS = 12;

/** Your legs (phase 28): first 9 against the rest of the leg, and darts at the double per leg you win. */
export function Legs() {
  const sessions = useSessions();
  const r = useMemo(() => (sessions ? legReport(sessions, { dayOf }) : null), [sessions]);
  if (!r) return <div className="page"><p className="muted">Loading…</p></div>;

  return (
    <div className="page legs-page">
      <h1>Your legs</h1>
      <p className="muted">From your X01 games: how you start a leg, and how many darts you need at the double to win it.</p>
      {r.legs === 0 ? (
        <section className="card"><p className="muted">No X01 legs yet. Play X01 (against the computer or a friend) and they show up here.</p></section>
      ) : (
        <>
          <First9 f={r.first9} />
          <Doubles d={r.doubles} />
          <PracticeCard kinds={['scoring', 'doubles']} />
        </>
      )}
    </div>
  );
}

function first9Text(f: First9Report): string {
  const by = f.diff === null ? '' : `${Math.abs(f.diff).toFixed(1)} points`;
  switch (f.verdict) {
    case 'strong-start': return `You start legs strongly: your first 9 is ${by} above your later scoring darts, leg by leg (${f.legs} legs). Keep that focus as the leg goes on.`;
    case 'slow-start': return `You need time to settle: your first 9 is ${by} below your later scoring darts, leg by leg (${f.legs} legs). A few warm-up visits at the treble before the first leg can close that gap.`;
    case 'steady': return `Your scoring holds steady through the leg: the difference between your first 9 and your later scoring darts could be chance (${f.legs} legs).`;
    case 'few': return `Needs ${LEG_MIN_LEGS} legs that go past 9 darts while still above 170 (501 or more) to judge; ${f.legs === 0 ? 'none yet' : `${f.legs} so far`}.`;
  }
}

function First9({ f }: { f: First9Report }) {
  return (
    <section className="card" aria-label="First 9">
      <h2>First 9</h2>
      <table className="band-table dart-table" aria-label="First 9 against the rest">
        <thead><tr><th scope="col">Darts</th><th scope="col">Average</th></tr></thead>
        <tbody>
          <tr><th scope="row">First 9</th><td>{avg(f.compared?.first9 ?? f.average)}</td></tr>
          <tr><th scope="row">Later scoring darts</th><td>{avg(f.compared?.later ?? null)}</td></tr>
          <tr><th scope="row">Whole leg</th><td className="muted">{avg(f.compared?.whole ?? f.fullAverage)}</td></tr>
        </tbody>
      </table>
      <p className={`small fade-verdict ${f.verdict === 'slow-start' ? 'fades' : f.verdict === 'strong-start' ? 'improves' : ''}`}>{first9Text(f)}</p>
      <p className="muted small">Three-dart averages. &quot;Later scoring darts&quot; are the darts after the 9th while you are above 170, so not yet on a finish. The whole-leg average also counts the darts at a finish, so it is usually lower.
        {f.compared && ` Over the ${f.legs} legs compared; your first 9 over all X01 legs is ${avg(f.average)}.`}</p>
    </section>
  );
}

function changeText(d: LegDoublesReport): string {
  const c = d.change;
  if (c.verdict === 'few') return `Needs ${LEG_MIN_LEGS * 2} legs won to say whether you are getting quicker at the double.`;
  const from = `${c.earlier!.toFixed(1)} to ${c.recent!.toFixed(1)} darts per leg`;
  switch (c.verdict) {
    case 'better': return `You are getting quicker at the double: from ${from} (your earlier half of legs won against the recent half).`;
    case 'worse': return `You need more darts at the double than before: from ${from}. Time for a doubles session?`;
    case 'steady': return `About the same as before (${from}): the change could be chance.`;
  }
}

function Doubles({ d }: { d: LegDoublesReport }) {
  const top = Math.max(...d.spread.map((b) => b.share));
  const weeks = d.weeks.slice(-WEEKS);
  const most = Math.max(...weeks.map((w) => w.perLeg ?? 0));
  return (
    <section className="card" aria-label="Darts at the double">
      <h2>Darts at the double</h2>
      {d.perLeg === null ? <p className="muted">No legs won with double out yet{d.excluded ? ' (legs entered as visit totals have no single darts)' : ''}.</p> : (
        <>
          <p className="small">{d.perLeg.toFixed(1)} darts at the double per leg won ({d.won} leg{d.won === 1 ? '' : 's'}).</p>
          <table className="band-table" aria-label="Darts at the double per leg">
            <thead><tr><th scope="col">Darts</th><th scope="col"><span className="sr-only">Share</span></th><th scope="col">Share</th><th scope="col">Legs</th></tr></thead>
            <tbody>
              {d.spread.map((b) => (
                <tr key={b.label}>
                  <th scope="row">{b.label}</th>
                  <td className="band-bar"><span style={{ width: `${top ? Math.max(b.share > 0 ? 2 : 0, (b.share / top) * 100) : 0}%` }} /></td>
                  <td>{pct(b.share)}</td>
                  <td className="muted">{b.legs}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Over time</h3>
          <table className="band-table" aria-label="Darts at the double by week">
            <thead><tr><th scope="col">Week of</th><th scope="col"><span className="sr-only">Darts per leg</span></th><th scope="col">Per leg</th><th scope="col">Legs</th></tr></thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.week}>
                  <th scope="row">{weekLabel(w.week)}</th>
                  <td className="band-bar"><span style={{ width: `${most ? ((w.perLeg ?? 0) / most) * 100 : 0}%` }} /></td>
                  <td>{avg(w.perLeg)}</td>
                  <td className="muted">{w.legs}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`small fade-verdict ${d.change.verdict === 'worse' ? 'fades' : d.change.verdict === 'better' ? 'improves' : ''}`}>{changeText(d)}</p>
          <p className="muted small">
            Darts thrown while you stand on a one-dart finish (40, 32, the bull …), double out only. Shorter bars are better.
            {d.notWon.legs > 0 && ` In ${d.notWon.legs} leg${d.notWon.legs === 1 ? '' : 's'} you reached a double without checking out (${d.notWon.darts} darts).`}
            {d.excluded > 0 && ` ${d.excluded} leg${d.excluded === 1 ? '' : 's'} won are left out: a visit near the finish was entered as a total.`}
          </p>
        </>
      )}
    </section>
  );
}
