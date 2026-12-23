import { PracticeCard } from '../../components/Practice';
import { useMemo, useState } from 'react';
import { CURVE_MIN_DARTS, SITTING_GAP_MIN, addDays, sessionCurve, type SessionCurve } from '@dft/modes';
import { useSettings } from '../../app/profile';
import { modelOf, today } from '../../app/plan';
import { dayOf, useSessions } from '../../app/progress';
import { Segmented } from '../checkout-trainer/TrainerSetup';

type PeriodKey = 'all' | '30' | '7';
const pct = (v: number) => `${Math.round(v * 100)}%`;
const points = (v: number) => `${Math.abs(Math.round(v * 100))} points`;

/** Session curve (phase 24): how your darts hold up from the first dart of a practice to the last. */
export function Curve() {
  const [settings] = useSettings();
  const sessions = useSessions();
  const [period, setPeriod] = useState<PeriodKey>('all');
  const now = today();
  const c = useMemo(() => {
    if (!settings || !sessions) return null;
    const p = period === 'all' ? null : { from: addDays(now, -(Number(period) - 1)), to: now };
    return sessionCurve(sessions, { model: modelOf(settings), dayOf, period: p });
  }, [settings, sessions, period, now]);
  if (!c) return <div className="page"><p className="muted">Loading…</p></div>;

  return (
    <div className="page curve-page">
      <h1>Session curve</h1>
      <p className="muted">How your darts hold up from the first dart of a practice to the last: do you need a warm-up, and when do you tire?</p>
      <div className="trend-filters">
        <Segmented value={period} options={[['all', 'All time'], ['30', 'Last 30 days'], ['7', 'Last 7 days']]} onChange={(v) => setPeriod(v as PeriodKey)} />
      </div>
      {c.sittings === 0 ? (
        <section className="card"><p className="muted">No aimed darts in this period yet.</p></section>
      ) : (
        <>
          <CurveTable c={c} />
          <section className="card" aria-label="What it means">
            <h2>Warm-up</h2>
            <p className={`small fade-verdict ${c.warmup.verdict === 'warms-up' ? 'fades' : ''}`}>{warmupText(c)}</p>
            <h2>Session length</h2>
            <p className={`small fade-verdict ${c.tiredness.verdict === 'tires' ? 'fades' : c.tiredness.verdict === 'holds' ? 'improves' : ''}`}>{lengthText(c)}</p>
          </section>
          <PracticeCard kinds={['warmup']} />
        </>
      )}
    </div>
  );
}

function CurveTable({ c }: { c: SessionCurve }) {
  const rows = c.buckets.filter((b) => b.darts > 0);
  // Bars: your rate against prediction, centred on "as predicted", scaled to the largest difference.
  const scale = Math.max(0.05, ...rows.map((b) => Math.abs(b.residual!)));
  return (
    <section className="card" aria-label="Your session curve">
      <h2>Dart by dart through a sitting</h2>
      <p className="small">{c.sittings} sitting{c.sittings === 1 ? '' : 's'}. Sessions on the same day less than {SITTING_GAP_MIN} minutes apart count as one sitting.</p>
      <table className="band-table curve-table" aria-label="Session curve">
        <thead><tr><th scope="col">Dart</th><th scope="col"><span className="sr-only">Against prediction</span></th><th scope="col">Hit</th><th scope="col">Predicted</th><th scope="col">Darts</th></tr></thead>
        <tbody>
          {rows.map((b) => {
            const r = b.residual!;
            const w = `${(Math.abs(r) / scale) * 50}%`;
            return (
              <tr key={b.label} className={b.darts < CURVE_MIN_DARTS ? 'few' : undefined}>
                <th scope="row">{b.label}</th>
                <td className="diverge-bar" aria-label={`${r >= 0 ? '+' : '−'}${Math.abs(Math.round(r * 100))} points`}>
                  <span className={r >= 0 ? 'up' : 'down'} style={r >= 0 ? { left: '50%', width: w } : { right: '50%', width: w }} />
                </td>
                <td>{pct(b.rate!)}</td>
                <td className="muted">{pct(b.expected!)}</td>
                <td className="muted">{b.darts}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">Bars right of the line: you hit more than your scatter predicts for those targets; left: less. Comparing with the prediction keeps easy warm-up targets and late doubles from skewing it. Stretches under {CURVE_MIN_DARTS} darts are greyed out and not judged.</p>
    </section>
  );
}

function minutes(c: SessionCurve, darts: number): string {
  return c.secondsPerDart === null ? '' : ` (about ${Math.max(1, Math.round((darts * c.secondsPerDart) / 60))} minutes)`;
}

function warmupText(c: SessionCurve): string {
  const g = c.warmup.gain;
  switch (c.warmup.verdict) {
    case 'warms-up': return `Your first 9 darts hit ${points(g!)} less than darts 10–30, against prediction. Warm up before the darts that count: a round of Around the Clock does it.`;
    case 'ready': return g !== null && g < 0
      ? 'You start sharp: your first 9 darts hit at least as well as the next ones.'
      : 'You are ready from the first dart: the difference to darts 10–30 could be chance.';
    case 'few': return `Needs ${CURVE_MIN_DARTS} aimed darts among the first 9 of your sittings and ${CURVE_MIN_DARTS} among darts 10–30 to judge.`;
  }
}

function lengthText(c: SessionCurve): string {
  const t = c.tiredness;
  switch (t.verdict) {
    case 'tires': {
      const n = c.suggestedDarts!;
      return `Your darts drop after about ${n} darts${minutes(c, n)}: from dart ${t.dropFrom} you hit ${points(t.drop!)} less than your best stretch before it, against prediction. Keep focused practice to about ${n} darts, or take a short break there.`;
    }
    case 'holds': return `No drop up to dart ${t.upTo}${minutes(c, t.upTo!)}: your darts hold up as long as you have practised so far. Longer sittings will show where your limit is.`;
    case 'few': return `Needs two stretches with ${CURVE_MIN_DARTS} aimed darts each to look for tiredness.`;
  }
}
