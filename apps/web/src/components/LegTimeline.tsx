/**
 * The X01 leg timeline (phase 30): each player's score left against the darts they have thrown, one leg at a time,
 * with who threw first, who led and a visit-by-visit table.
 */
import { useEffect, useRef, useState } from 'react';
import { legTimelines, type LegTimeline as Leg, type TimelineStep, type X01State } from '@dft/modes';

const H = 170, PAD = { l: 34, r: 46, t: 10, b: 22 };

export function LegTimeline({ state, seat }: { state: X01State; seat: number }) {
  const legs = legTimelines(state);
  const [pick, setPick] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (legs.length === 0) return null;
  const leg = legs.find((l) => l.leg === pick) ?? legs.at(-1)!;
  // You first, then the others in seat order.
  const order = [seat, ...leg.lines.map((l) => l.player).filter((p) => p !== seat)];
  const name = (p: number) => leg.lines[p]!.name;
  const won = leg.winner !== null ? leg.lines[leg.winner]!.steps.at(-1)! : null;
  return (
    <section className="card leg-timeline" aria-label="Leg timeline">
      <h2>Leg timeline</h2>
      {legs.length > 1 && (
        <div className="segmented small tl-legs" role="radiogroup" aria-label="Leg">
          {legs.map((l) => (
            <button key={l.leg} type="button" role="radio" aria-checked={l.leg === leg.leg} className={l.leg === leg.leg ? 'on' : ''} onClick={() => setPick(l.leg)}>
              Leg {l.leg + 1}
            </button>
          ))}
        </div>
      )}
      <p className="muted small">
        {name(leg.starter)} threw first
        {won && leg.winner !== null ? ` · ${name(leg.winner)} checked out ${won.scored} in ${won.darts} darts` : ' · not finished'}
      </p>
      {leg.lines.length > 1 && leg.rounds.length > 0 && <p className="small">{leadText(leg, seat)}</p>}
      <div className="tl-legend small muted" aria-hidden>
        {order.map((p, i) => <span key={p}><span className={`tl-key k${Math.min(i, 3)}`} /> {name(p)}</span>)}
      </div>
      <div ref={ref}>
        <Chart leg={leg} order={order} width={width} />
      </div>
      <VisitTable leg={leg} order={order} />
    </section>
  );
}

function leadText(leg: Leg, seat: number): string {
  const n = leg.rounds.length;
  const me = leg.lines[seat]!.name;
  const parts = [`${me} ahead after ${leg.ahead[seat]} of ${n} round${n === 1 ? '' : 's'}`];
  const level = leg.rounds.filter((r) => r.leader === null).length;
  if (level) parts.push(`level after ${level}`);
  parts.push(leg.leadChanges ? `the lead changed ${leg.leadChanges} time${leg.leadChanges === 1 ? '' : 's'}` : 'the lead never changed');
  return `${parts.join(', ')}.`;
}

function Chart({ leg, order, width }: { leg: Leg; order: readonly number[]; width: number }) {
  const maxDarts = Math.max(3, ...leg.lines.map((l) => l.steps.at(-1)?.darts ?? 0));
  const plotW = width - PAD.l - PAD.r, plotH = H - PAD.t - PAD.b;
  const x = (d: number) => PAD.l + (d / maxDarts) * plotW;
  const y = (v: number) => PAD.t + plotH - (v / leg.start) * plotH;
  const every = 3 * Math.max(1, Math.ceil(maxDarts / 3 / 5));
  const xTicks = Array.from({ length: Math.floor(maxDarts / every) + 1 }, (_, i) => i * every);
  const half = Math.round(leg.start / 2);
  const summary = `Leg ${leg.leg + 1}: ${order.map((p) => {
    const l = leg.lines[p]!, last = l.steps.at(-1);
    return `${l.name} ${last ? (last.result === 'checkout' ? `checked out in ${last.darts} darts` : `${last.remaining} left after ${last.darts} darts`) : 'no visits'}`;
  }).join('; ')}`;
  return (
    <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={summary} className="tl-chart">
      {[0, half, leg.start].map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} className="trend-grid" />
          <text x={PAD.l - 6} y={y(t) + 3.5} className="trend-axis" textAnchor="end">{t}</text>
        </g>
      ))}
      {xTicks.map((d) => <text key={d} x={x(d)} y={H - 6} className="trend-axis" textAnchor="middle">{d}</text>)}
      <text x={width - PAD.r + 14} y={H - 6} className="trend-axis">darts</text>
      {[...order].reverse().map((p) => {
        const i = order.indexOf(p), k = Math.min(i, 3), l = leg.lines[p]!;
        const pts = [{ darts: 0, remaining: leg.start }, ...l.steps];
        const last = l.steps.at(-1);
        return (
          <g key={p} className={`tl-series k${k}`}>
            <path d={pts.map((s, j) => `${j ? 'L' : 'M'}${x(s.darts).toFixed(1)},${y(s.remaining).toFixed(1)}`).join('')} className="tl-line" />
            {l.steps.map((s) => (
              <circle key={s.visit} cx={x(s.darts)} cy={y(s.remaining)} r={s.result === 'checkout' ? 5 : 3.5} className={`tl-dot ${s.result}`} />
            ))}
            {last && last.result !== 'checkout' && (
              <text x={x(last.darts) + 6} y={y(last.remaining) - 6} className="trend-end">{last.remaining}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const cell = (s: TimelineStep | undefined) =>
  !s ? '' : s.result === 'checkout' ? `${s.scored} out` : s.result === 'bust' ? `Bust → ${s.remaining}` : `${s.scored} → ${s.remaining}`;

function VisitTable({ leg, order }: { leg: Leg; order: readonly number[] }) {
  return (
    <div className="table-scroll">
      <table className="trend-table tl-table" aria-label={`Leg ${leg.leg + 1} visit by visit`}>
        <thead><tr><th>Round</th>{order.map((p) => <th key={p}>{leg.lines[p]!.name}</th>)}</tr></thead>
        <tbody>
          {leg.rounds.map((r, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              {order.map((p) => {
                const s = leg.lines[p]!.steps[i];
                return <td key={p} className={s ? s.result : ''} title={s?.hits.join(' ') || undefined}>{cell(s)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
