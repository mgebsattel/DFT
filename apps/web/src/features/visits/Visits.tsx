import { PracticeCard } from '../../components/Practice';
import { useMemo, useState } from 'react';
import { MIN_POSITION_DARTS, addDays, visitBreakdown, type VisitBreakdown, type VisitSpread } from '@dft/modes';
import { useSettings } from '../../app/profile';
import { modelOf, today } from '../../app/plan';
import { dayOf, useSessions } from '../../app/progress';
import { Segmented } from '../checkout-trainer/TrainerSetup';

type PeriodKey = 'all' | '30' | '7';
const pct = (v: number) => `${Math.round(v * 100)}%`;
const ORD = ['1st', '2nd', '3rd'];

/** Visits and darts (phase 23): how your scoring visits spread, and how the darts of a visit hold up. */
export function Visits() {
  const [settings] = useSettings();
  const sessions = useSessions();
  const [period, setPeriod] = useState<PeriodKey>('all');
  const now = today();
  const b = useMemo(() => {
    if (!settings || !sessions) return null;
    const p = period === 'all' ? null : { from: addDays(now, -(Number(period) - 1)), to: now };
    return visitBreakdown(sessions, { model: modelOf(settings), dayOf, period: p });
  }, [settings, sessions, period, now]);
  if (!b) return <div className="page"><p className="muted">Loading…</p></div>;

  return (
    <div className="page visits-page">
      <h1>Visits and darts</h1>
      <p className="muted">How your scoring visits spread, and whether your darts hold up from the first to the third of a visit.</p>
      <div className="trend-filters">
        <Segmented value={period} options={[['all', 'All time'], ['30', 'Last 30 days'], ['7', 'Last 7 days']]} onChange={(v) => setPeriod(v as PeriodKey)} />
      </div>
      <VisitScores title="Your scoring visits" v={b.visits} pointsByDart={b.pointsByDart} empty="No full visits in the scoring trainer in this period yet." />
      <VisitScores title="Your X01 scoring visits" v={b.x01Visits} empty="No X01 visits above 170 in this period yet." />
      <DartsOfVisit b={b} />
      <PracticeCard kinds={['scoring']} />
    </div>
  );
}

/** A spread of visit scores; `pointsByDart` only where every dart goes at a scoring target. */
function VisitScores({ title, v, pointsByDart, empty }: { title: string; v: VisitSpread | null; pointsByDart?: VisitBreakdown['pointsByDart']; empty: string }) {
  return (
    <section className="card" aria-label={title}>
      <h2>{title}</h2>
      {!v ? <p className="muted">{empty}</p> : (
        <>
          <p className="small">
            Average <strong>{v.mean.toFixed(1)}</strong> · half your visits score <strong>{v.median}</strong> or more · most land within <strong>±{Math.round(v.sd)}</strong> of the average ({v.n} visits).
          </p>
          {/* Bars scaled to the most common band, so the shape of your spread is easy to see. */}
          <table className="band-table" aria-label={pointsByDart ? 'Visit scores' : 'X01 visit scores'}>
            <thead><tr><th scope="col">Visit</th><th scope="col"><span className="sr-only">Share</span></th><th scope="col">Share</th><th scope="col">Visits</th></tr></thead>
            <tbody>
              {v.bands.map((band) => (
                <tr key={band.label}>
                  <th scope="row">{band.label}</th>
                  <td className="band-bar"><span style={{ width: `${Math.max(band.share > 0 ? 2 : 0, (band.share / Math.max(...v.bands.map((x) => x.share))) * 100)}%` }} /></td>
                  <td>{pct(band.share)}</td>
                  <td className="muted">{band.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {pointsByDart?.every((p) => p !== null) && (
            <p className="small">Points per dart: {pointsByDart.map((p, i) => `${ORD[i]} ${p!.toFixed(1)}`).join(' · ')}.
              {pointsByDart[2]! < pointsByDart[0]! - 3 && ' Your third dart scores less: a blocked bed? Switch to T19 when the T20 is covered.'}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function fadeText(b: VisitBreakdown): string {
  const f = b.fade;
  const pts = f.change === null ? '' : `${Math.abs(Math.round(f.change * 100))} points`;
  switch (f.verdict) {
    case 'fades': return `Your third dart fades: its hit rate is ${pts} lower than your first dart's, measured against what your scatter predicts for the targets. Usually rushing or blocked lines: reset your stance before the third dart.`;
    case 'improves': return `Your third dart is your best: its hit rate is ${pts} higher than your first dart's, against prediction. Your first dart may be the one to settle: take a moment before it.`;
    case 'steady': return 'Your darts hold up through the visit: the difference between your first and third dart could be chance.';
    case 'few': return `Needs ${MIN_POSITION_DARTS} aimed darts as first and as third dart of a visit to judge.`;
  }
}

function DartsOfVisit({ b }: { b: VisitBreakdown }) {
  const any = b.byDart.some((d) => d.darts > 0);
  return (
    <section className="card" aria-label="Darts of a visit">
      <h2>Dart 1, 2 and 3</h2>
      {!any ? <p className="muted">No aimed darts in this period yet.</p> : (
        <>
          <table className="band-table dart-table" aria-label="Darts of a visit">
            <thead><tr><th scope="col">Dart</th><th scope="col">Hit</th><th scope="col">Predicted</th><th scope="col">Darts</th></tr></thead>
            <tbody>
              {b.byDart.map((d) => (
                <tr key={d.position}>
                  <th scope="row">{ORD[d.position - 1]} dart</th>
                  <td>{d.rate === null ? '–' : pct(d.rate)}</td>
                  <td className="muted">{d.expected === null ? '–' : pct(d.expected)}</td>
                  <td className="muted">{d.darts}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`small fade-verdict ${b.fade.verdict}`}>{fadeText(b)}</p>
          <p className="muted small">From every dart with a known aim, in every mode. &quot;Predicted&quot; is what your scatter hits at the same targets: third darts often go at doubles or the bull, so their raw rate is lower anyway.</p>
        </>
      )}
    </section>
  );
}
