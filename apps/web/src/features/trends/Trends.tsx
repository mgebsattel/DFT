import { PracticeCard } from '../../components/Practice';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MODE_REGISTRY, weeklyTrends, type Goal, type TrendWeek } from '@dft/modes';
import { useSettings } from '../../app/profile';
import { modelOf, today } from '../../app/plan';
import { dayOf, useSessions } from '../../app/progress';
import { Segmented } from '../checkout-trainer/TrainerSetup';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMonth = (week: string) => `${Number(week.slice(8, 10))} ${MONTHS[Number(week.slice(5, 7)) - 1]}`;
const weekName = (week: string) => `Week of ${dayMonth(week)} ${week.slice(0, 4)}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

type Span = '12' | '26' | '52';

/** Weekly trends as small charts on one shared week axis: tap a week to see it in every chart and its details. */
export function Trends() {
  const [settings] = useSettings();
  const sessions = useSessions();
  const [span, setSpan] = useState<Span>('12');
  const [view, setView] = useState<'charts' | 'table'>('charts');
  const [sel, setSel] = useState<number | null>(null);
  // Mouse hover shows a week in every chart for as long as the pointer is there; a tap or click keeps it.
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(340);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [view, sessions, settings]);

  const weeks = useMemo(
    () => (settings && sessions ? weeklyTrends(sessions, { today: today(), dayOf, model: modelOf(settings), weeks: Number(span) }) : null),
    [settings, sessions, span],
  );
  useEffect(() => setSel(null), [span]);

  if (!weeks || !settings || !sessions) return <div className="page"><p className="muted">Loading…</p></div>;
  const goal = (k: Goal['kind']) => settings.goals?.find((g) => g.kind === k)?.target ?? null;
  const daysGoal = goal('days') ?? (settings.goals ? null : 4);
  const scoringGoal = goal('scoring');
  const doublesGoal = goal('doubles');
  const common = { weeks, width, sel: hover ?? sel, onSel: setSel, onHover: setHover };

  return (
    <div className="page trends-page">
      <h1>Trends</h1>
      <p className="muted">One point per week. Weeks need {30} darts for a scoring or doubles point and 5 finishes for a checkout point. X01 scoring: visits that start above 170. Tap a week to see it in every chart. <a href="#/compare">Compare two periods →</a></p>
      <div className="trend-filters">
        <Segmented value={span} options={[['12', '12 weeks'], ['26', '6 months'], ['52', '1 year']]} onChange={(v) => setSpan(v as Span)} />
        <Segmented value={view} options={[['charts', 'Charts'], ['table', 'Table']]} onChange={(v) => setView(v as 'charts' | 'table')} />
      </div>

      <section aria-label="Trends" ref={box}>
        {view === 'charts' ? (
          <>
            <TrendChart {...common} title="Training days" kind="bars" values={weeks.map((w) => w.days)} format={(v) => `${v} day${v === 1 ? '' : 's'}`} axis={(v) => String(Math.round(v))} fixed={[0, 7]} goal={daysGoal} goalText={(g) => `Goal ${g}`} weekButtons />
            <TrendChart {...common} title="Scoring average" values={weeks.map((w) => w.scoring?.average ?? null)} format={(v) => v.toFixed(1)} axis={(v) => String(Math.round(v))} empty="No week with 30 darts in the scoring trainer yet."  goal={scoringGoal} goalText={(g) => `Goal ${g}`} />
            <TrendChart {...common} title="X01 scoring" values={weeks.map((w) => w.x01Scoring?.average ?? null)} format={(v) => v.toFixed(1)} axis={(v) => String(Math.round(v))} empty="No week with 30 X01 darts above 170 yet." />
            <TrendChart {...common} title="Doubles hit rate" values={weeks.map((w) => w.doubles?.rate ?? null)} format={pct} empty="No week with 30 darts at doubles yet."  fixed={[0, null]} goal={doublesGoal} goalText={(g) => `Goal ${pct(g)}`} />
            <TrendChart
              {...common} title="Checkout rate" values={weeks.map((w) => w.checkout?.rate ?? null)} format={pct} empty="No week with 5 finishes at the board yet."  fixed={[0, null]}
              reference={weeks.map((w) => w.checkout?.expected ?? null)} referenceName="Your scatter predicts"
            />
            <TrendChart {...common} title="121 ladder high" values={weeks.map((w) => w.ladder)} format={(v) => String(v)} axis={(v) => String(Math.round(v))} empty="No 121 checkout in these weeks yet." />
          </>
        ) : (
          <TrendTable weeks={weeks} onSel={(i) => { setSel(i); setView('charts'); }} />
        )}
      </section>

      {sel !== null && weeks[sel] && <WeekDetail week={weeks[sel]} sessions={sessions} />}
      <PracticeCard kinds={['scoring', 'doubles', 'finishing']} />
    </div>
  );
}

// ── Chart ───────────────────────────────────────────────────────────────────

const H = 132, PAD = { l: 34, r: 58, t: 12, b: 22 };

interface ChartProps {
  title: string;
  weeks: readonly TrendWeek[];
  values: readonly (number | null)[];
  format: (v: number) => string;
  /** Axis ticks (default: `format`). */
  axis?: (v: number) => string;
  /** Shown in place of the plot when no week has a value. */
  empty?: string;
  width: number;
  sel: number | null;
  onSel: (i: number) => void;
  onHover: (i: number | null) => void;
  kind?: 'line' | 'bars';
  /** Fixed ends of the y-axis (null = from the data). */
  fixed?: [number | null, number | null];
  goal?: number | null;
  goalText?: (g: number) => string;
  /** A second, dashed line in the secondary ink (e.g. what your scatter predicts). */
  reference?: readonly (number | null)[];
  referenceName?: string;
  /** Make the week columns focusable buttons (once per page). */
  weekButtons?: boolean;
}

function niceDomain(vals: number[], fixed: [number | null, number | null] = [null, null]): [number, number] {
  let lo = fixed[0] ?? Math.min(...vals), hi = fixed[1] ?? Math.max(...vals);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (hi - lo < 1e-9) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
  const span = hi - lo;
  const step = 10 ** Math.floor(Math.log10(span / 2));
  const unit = [1, 2, 5, 10].map((m) => m * step).find((u) => span / u <= 4) ?? step * 10;
  return [fixed[0] ?? Math.floor(lo / unit) * unit, fixed[1] ?? Math.ceil(hi / unit) * unit];
}

/** Path through the points, broken where a week has no value. */
function linePath(pts: readonly ({ x: number; y: number } | null)[]): string {
  let d = '', pen = false;
  for (const p of pts) {
    if (!p) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    pen = true;
  }
  return d;
}

function TrendChart({ title, weeks, values, format, axis = format, empty = 'No data in these weeks yet.', width, sel, onSel, onHover, kind = 'line', fixed, goal = null, goalText, reference, referenceName, weekButtons }: ChartProps) {
  const n = weeks.length;
  const present = values.map((v, i) => (v === null ? null : i)).filter((i): i is number => i !== null);
  const lastIdx = present.at(-1) ?? null;
  const shownIdx = sel ?? lastIdx;
  const shown = shownIdx !== null ? values[shownIdx] ?? null : null;

  const domainVals = [...present.map((i) => values[i]!), ...(reference ?? []).filter((v): v is number => v !== null), ...(goal !== null ? [goal] : [])];
  const [lo, hi] = niceDomain(domainVals.length ? domainVals : [0, 1], fixed);
  const plotW = width - PAD.l - PAD.r, plotH = H - PAD.t - PAD.b;
  const band = plotW / n;
  const x = (i: number) => PAD.l + (i + 0.5) * band;
  const y = (v: number) => PAD.t + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const ticks = lastIdx === null ? [] : [...new Set([lo, Math.round(((lo + hi) / 2) * 1000) / 1000, hi])];
  const labelEvery = Math.max(1, Math.ceil(n / 4));
  const markers = n <= 26;

  const summary = lastIdx === null
    ? `${title}: no data in these weeks`
    : `${title}: ${format(values[lastIdx]!)} in the week of ${dayMonth(weeks[lastIdx]!.week)} ${weeks[lastIdx]!.week.slice(0, 4)}${goal !== null && goalText ? ` (${goalText(goal)})` : ''}`;

  return (
    <figure className="trend-chart">
      <figcaption>
        <span className="trend-title">{title}</span>
        <span className="trend-value">
          {shown !== null ? format(shown) : '–'}
          <span className="muted small"> {shownIdx !== null ? `wk ${dayMonth(weeks[shownIdx]!.week)}` : ''}</span>
        </span>
      </figcaption>
      {reference && (
        <div className="trend-legend small muted" aria-hidden>
          <span className="key-line" /> You <span className="key-line dashed" /> {referenceName}
        </div>
      )}
      <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={summary} onPointerLeave={() => onHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} className="trend-grid" />
            <text x={PAD.l - 6} y={y(t) + 3.5} className="trend-axis" textAnchor="end">{axis(t)}</text>
          </g>
        ))}
        {weeks.map((w, i) => (i % labelEvery === (n - 1) % labelEvery ? (
          <text key={w.week} x={x(i)} y={H - 6} className="trend-axis" textAnchor="middle">{dayMonth(w.week)}</text>
        ) : null))}
        {goal !== null && goalText && (
          <g>
            <line x1={PAD.l} x2={width - PAD.r} y1={y(goal)} y2={y(goal)} className="trend-goal" />
            <text x={width - PAD.r + 6} y={y(goal) + 3.5} className="trend-goal-label">{goalText(goal)}</text>
          </g>
        )}
        {lastIdx === null && <text x={PAD.l + plotW / 2} y={PAD.t + plotH / 2} className="trend-empty" textAnchor="middle">{empty}</text>}
        {lastIdx === null && <line x1={PAD.l} x2={width - PAD.r} y1={PAD.t + plotH} y2={PAD.t + plotH} className="trend-grid" />}
        {sel !== null && <line x1={x(sel)} x2={x(sel)} y1={PAD.t} y2={PAD.t + plotH} className="trend-cross" />}
        {kind === 'bars'
          ? values.map((v, i) => {
              if (!v) return null;
              const bw = Math.min(24, band * 0.6), x0 = x(i) - bw / 2, top = y(v), base = y(lo), r = Math.min(4, bw / 2, base - top);
              return (
                <path
                  key={i} className={`trend-bar ${sel === i ? 'sel' : ''}`}
                  d={`M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`}
                />
              );
            })
          : (
            <>
              {reference && <path d={linePath(reference.map((v, i) => (v === null ? null : { x: x(i), y: y(v) })))} className="trend-ref" />}
              {reference?.map((v, i) => (v !== null ? <circle key={`r${i}`} cx={x(i)} cy={y(v)} r={3} className="trend-ref-dot" /> : null))}
              <path d={linePath(values.map((v, i) => (v === null ? null : { x: x(i), y: y(v) })))} className="trend-line" />
              {values.map((v, i) => (v !== null && (markers || i === lastIdx || i === sel) ? (
                <circle key={i} cx={x(i)} cy={y(v)} r={i === sel ? 5.5 : 4} className="trend-dot" />
              ) : null))}
            </>
          )}
        {lastIdx !== null && sel === null && (
          <text x={Math.min(x(lastIdx) + 8, width - PAD.r + 6)} y={y(values[lastIdx]!) - 8} className="trend-end">{format(values[lastIdx]!)}</text>
        )}
        {weeks.map((w, i) => (
          <rect
            key={w.week} x={PAD.l + i * band} y={0} width={band} height={H} className="trend-hit"
            {...(weekButtons
              ? { role: 'button', tabIndex: 0, 'aria-label': weekName(w.week), 'aria-pressed': sel === i, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSel(i); } } }
              : { 'aria-hidden': true })}
            onClick={() => onSel(i)}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') onHover(i); }}
          />
        ))}
      </svg>
    </figure>
  );
}

// ── Week details and table ──────────────────────────────────────────────────

function WeekDetail({ week: w, sessions }: { week: TrendWeek; sessions: readonly { id: string; modeId: string }[] }) {
  const byMode = new Map<string, number>();
  for (const id of w.sessions) {
    const s = sessions.find((x) => x.id === id);
    if (s) byMode.set(s.modeId, (byMode.get(s.modeId) ?? 0) + 1);
  }
  const modes = [...byMode].sort((a, b) => b[1] - a[1]).map(([id, k]) => `${k} × ${MODE_REGISTRY.find((m) => m.id === id)?.name ?? id}`);
  return (
    <section className="card trend-week" aria-label={weekName(w.week)}>
      <h2>{weekName(w.week)}</h2>
      <p>{w.days} day{w.days === 1 ? '' : 's'} trained{modes.length ? `: ${modes.join(', ')}` : ''}.</p>
      <dl className="trend-dl">
        <dt>Scoring average</dt><dd>{w.scoring ? (w.scoring.average !== null ? `${w.scoring.average.toFixed(1)} (${w.scoring.darts} darts)` : `${w.scoring.darts} darts, too few`) : '–'}</dd>
        <dt>X01 scoring</dt><dd>{w.x01Scoring ? (w.x01Scoring.average !== null ? `${w.x01Scoring.average.toFixed(1)} (${w.x01Scoring.darts} darts)` : `${w.x01Scoring.darts} darts, too few`) : '–'}</dd>
        <dt>Doubles</dt><dd>{w.doubles ? (w.doubles.rate !== null ? `${pct(w.doubles.rate)} of ${w.doubles.darts} darts` : `${w.doubles.darts} darts, too few`) : '–'}</dd>
        <dt>Checkouts</dt><dd>{w.checkout ? <>{w.checkout.checkouts} of {w.checkout.visits}{w.checkout.rate !== null && w.checkout.expected !== null ? ` (${pct(w.checkout.rate)}; your scatter ${pct(w.checkout.expected)})` : ', too few'}</> : '–'}</dd>
        <dt>121 high</dt><dd>{w.ladder ?? '–'}</dd>
      </dl>
    </section>
  );
}

function TrendTable({ weeks, onSel }: { weeks: readonly TrendWeek[]; onSel: (i: number) => void }) {
  return (
    <div className="table-scroll">
      <table className="trend-table" aria-label="Trends by week">
        <thead><tr><th>Week</th><th>Days</th><th>Scoring</th><th>X01</th><th>Doubles</th><th>Checkout</th><th>121</th></tr></thead>
        <tbody>
          {weeks.map((w, i) => ({ w, i })).reverse().map(({ w, i }) => (
            <tr key={w.week}>
              <td><button type="button" className="link" onClick={() => onSel(i)}>{dayMonth(w.week)}</button></td>
              <td>{w.days}</td>
              <td>{w.scoring?.average?.toFixed(1) ?? '–'}</td>
              <td>{w.x01Scoring?.average?.toFixed(1) ?? '–'}</td>
              <td>{w.doubles?.rate != null ? pct(w.doubles.rate) : '–'}</td>
              <td>{w.checkout?.rate != null ? `${pct(w.checkout.rate)} (${pct(w.checkout.expected!)})` : '–'}</td>
              <td>{w.ladder ?? '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
