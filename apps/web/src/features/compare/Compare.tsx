import { PracticeCard } from '../../components/Practice';
import { useMemo, useState } from 'react';
import { COMPARE_MIN, addDays, comparePeriods, type CompareKey, type CompareSide, type MetricComparison, type Period } from '@dft/modes';
import { useSettings } from '../../app/profile';
import { modelOf, today } from '../../app/plan';
import { dayOf, useSessions } from '../../app/progress';
import { Segmented } from '../checkout-trainer/TrainerSetup';

type Preset = '30' | '30all' | '7' | 'custom';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const EARLIEST = '2000-01-01';
const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number, s: string) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${s}`;

const MEASURES: Record<CompareKey, { name: string; value(v: number): string; change(v: number): string; unit(n: number): string; min: number }> = {
  scoring: { name: 'Scoring average', value: (v) => v.toFixed(1), change: (v) => signed(v, Math.abs(v).toFixed(1)), unit: (n) => `${n} visit${n === 1 ? '' : 's'}`, min: COMPARE_MIN.scoringVisits },
  x01: { name: 'X01 scoring', value: (v) => v.toFixed(1), change: (v) => signed(v, Math.abs(v).toFixed(1)), unit: (n) => `${n} visit${n === 1 ? '' : 's'}`, min: COMPARE_MIN.scoringVisits },
  doubles: { name: 'Doubles hit rate', value: pct, change: (v) => signed(v, `${Math.abs(Math.round(v * 100))} pts`), unit: (n) => `${n} dart${n === 1 ? '' : 's'}`, min: COMPARE_MIN.doubleDarts },
  checkout: { name: 'Checkouts', value: pct, change: (v) => signed(v, `${Math.abs(Math.round(v * 100))} pts`), unit: (n) => `${n} finish${n === 1 ? '' : 'es'}`, min: COMPARE_MIN.checkoutVisits },
  scatter: { name: 'Scatter', value: (v) => `${v.toFixed(1)} mm`, change: (v) => signed(v, `${Math.abs(v).toFixed(1)} mm`), unit: (n) => `${n} board dart${n === 1 ? '' : 's'}`, min: COMPARE_MIN.scatterDarts },
};

const PRACTICE = { scoring: 'scoring', x01: 'scoring', doubles: 'doubles', checkout: 'finishing' } as const;

const VERDICT = {
  better: { icon: '▲', text: 'Better' },
  worse: { icon: '▼', text: 'Worse' },
  same: { icon: '≈', text: 'Could be chance' },
  few: { icon: '·', text: 'Not enough data' },
} as const;

function periods(p: Preset, now: string, custom: { before: Period; after: Period }): { before: Period; after: Period } {
  switch (p) {
    case '30': return { before: { from: addDays(now, -59), to: addDays(now, -30) }, after: { from: addDays(now, -29), to: now } };
    case '30all': return { before: { from: EARLIEST, to: addDays(now, -30) }, after: { from: addDays(now, -29), to: now } };
    case '7': return { before: { from: addDays(now, -13), to: addDays(now, -7) }, after: { from: addDays(now, -6), to: now } };
    case 'custom': return custom;
  }
}

const periodName = (p: Period) => (p.from === EARLIEST ? `until ${short(p.to)}` : `${short(p.from)} – ${short(p.to)}`);

/** Compare two periods (phase 21): is my training working? */
export function Compare() {
  const [settings] = useSettings();
  const sessions = useSessions();
  const now = today();
  const [preset, setPreset] = useState<Preset>('30');
  const [custom, setCustom] = useState(() => periods('30', now, { before: { from: now, to: now }, after: { from: now, to: now } }));
  const { before, after } = periods(preset, now, custom);
  const rows = useMemo(
    () => (settings && sessions ? comparePeriods(sessions, { before, after, dayOf, model: modelOf(settings) }) : null),
    [settings, sessions, before.from, before.to, after.from, after.to], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // What got worse first, then the rest.
  const practise = useMemo(() => {
    const worse = (rows ?? []).filter((m) => m.verdict === 'worse' && m.key !== 'scatter').map((m) => PRACTICE[m.key as Exclude<CompareKey, 'scatter'>]);
    return [...new Set([...worse, ...Object.values(PRACTICE)])];
  }, [rows]);
  if (!rows) return <div className="page"><p className="muted">Loading…</p></div>;
  const setDate = (side: 'before' | 'after', end: 'from' | 'to', v: string) => v && setCustom((c) => ({ ...c, [side]: { ...c[side], [end]: v } }));

  return (
    <div className="page compare-page">
      <h1>Compare two periods</h1>
      <p className="muted">Is your training working? Each measure in an earlier period against a recent one, and whether the change is more than chance.</p>
      <div className="trend-filters">
        <Segmented
          value={preset}
          options={[['30', 'Last 30 days vs the 30 before'], ['30all', 'Last 30 days vs everything before'], ['7', 'Last 7 days vs the 7 before'], ['custom', 'Choose dates']]}
          onChange={(v) => setPreset(v as Preset)}
        />
      </div>
      {preset === 'custom' && (
        <div className="compare-dates">
          {(['before', 'after'] as const).map((side) => (
            <fieldset key={side}>
              <legend>{side === 'before' ? 'Earlier' : 'Recent'}</legend>
              <label className="field"><span>From</span><input type="date" value={custom[side].from} onChange={(e) => setDate(side, 'from', e.target.value)} /></label>
              <label className="field"><span>To</span><input type="date" value={custom[side].to} onChange={(e) => setDate(side, 'to', e.target.value)} /></label>
            </fieldset>
          ))}
        </div>
      )}

      <table className="compare-table" aria-label="Compare periods">
        <thead>
          <tr><th scope="col">Measure</th><th scope="col">Earlier<span>{periodName(before)}</span></th><th scope="col">Recent<span>{periodName(after)}</span></th><th scope="col">Change</th><th scope="col">Verdict</th></tr>
        </thead>
        <tbody>{rows.map((m) => <Row key={m.key} m={m} />)}</tbody>
      </table>

      <PracticeCard kinds={practise} />

      <div className="muted small compare-notes">
        <p>Scoring average is the scoring trainer; X01 scoring is your X01 visits that start above 170.</p>
        <p>Doubles and checkouts are judged against what your scatter predicts for the doubles and finishes you actually played, so an easier mix doesn&apos;t count as progress. Lower scatter is better.</p>
        <p>&quot;Better&quot; or &quot;Worse&quot; means a change this big would happen by chance less than 1 time in 20. &quot;Could be chance&quot; doesn&apos;t mean nothing changed: more darts make it clearer. Each period needs {COMPARE_MIN.scoringVisits} scoring visits, {COMPARE_MIN.doubleDarts} darts at doubles, {COMPARE_MIN.checkoutVisits} finishes at the board or {COMPARE_MIN.scatterDarts} darts entered on the board.</p>
        <p><a href="#/trends">Week by week in charts →</a></p>
      </div>
    </div>
  );
}

function Cell({ m, side }: { m: MetricComparison; side: CompareSide }) {
  const f = MEASURES[m.key];
  return (
    <td>
      <strong>{side.value === null ? '–' : f.value(side.value)}</strong>
      <span className="muted small">{f.unit(side.n)}{side.expected != null ? ` · predicted ${pct(side.expected)}` : ''}</span>
    </td>
  );
}

function Row({ m }: { m: MetricComparison }) {
  const f = MEASURES[m.key];
  const v = VERDICT[m.verdict];
  // The verdict is based on the predicted-adjusted change; say so when the two disagree in direction.
  const mixed = m.adjustedChange != null && m.change != null && Math.abs(m.change) >= 0.03 && Math.sign(m.adjustedChange) !== Math.sign(m.change);
  return (
    <tr>
      <th scope="row">{f.name}</th>
      <Cell m={m} side={m.before} />
      <Cell m={m} side={m.after} />
      <td>{m.change === null ? '–' : f.change(m.change)}{m.adjustedChange != null && <span className="muted small">{f.change(m.adjustedChange)} vs predicted</span>}</td>
      <td className={`compare-verdict ${m.verdict}`}>
        <span aria-hidden>{v.icon}</span> {v.text}
        {mixed && <span className="muted small">mostly the mix you played</span>}
      </td>
    </tr>
  );
}
