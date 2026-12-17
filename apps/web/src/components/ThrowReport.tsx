import { useMemo, useState } from 'react';
import { aimPoint, parseSegment } from '@dft/core';
import { analyseThrows, heatGrid, landingsOf, type Landing, type StoredSession } from '@dft/modes';
import { Dartboard } from './Dartboard';

const mm = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? '–' : `${v.toFixed(d)} mm`);
const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
const signed = (v: number | null, plus: string, minus: string) =>
  v === null ? '–' : Math.abs(v) < 0.5 ? 'centred' : `${Math.abs(v).toFixed(0)} mm ${v > 0 ? plus : minus}`;

/** "Your throw" for one session (shown after a game). Nothing when no dart was tapped on the board. */
export function SessionThrows({ session }: { session: StoredSession }) {
  const ls = useMemo(() => landingsOf(session), [session]);
  if (!ls.length) return <p className="muted small">Tip: enter darts on the Board to see where they land and how you drift.</p>;
  return <ThrowReport landings={ls} />;
}

/**
 * Where your darts landed: dots or a heat map on the board, filtered by target, with distance to the aim,
 * drift (average offset) and grouping (spread around your own average point).
 */
export function ThrowReport({ landings }: { landings: readonly Landing[] }) {
  const [view, setView] = useState<'dots' | 'heat'>('dots');
  const [target, setTarget] = useState('all');
  const all = useMemo(() => analyseThrows(landings), [landings]);
  const shown = useMemo(() => (target === 'all' ? landings : landings.filter((l) => l.aim === target)), [landings, target]);
  const a = useMemo(() => (target === 'all' ? all : analyseThrows(shown)), [all, shown, target]);
  const grid = useMemo(() => (view === 'heat' ? heatGrid(shown.map((l) => l.at)) : null), [view, shown]);
  const seg = target === 'all' ? null : parseSegment(target);
  const aim = seg ? aimPoint(seg) : null;

  return (
    <section className="card throw-report" aria-label="Your throw">
      <h2>Your throw</h2>
      <div className="row spread throw-controls">
        <div className="segmented small" role="radiogroup" aria-label="View">
          {(['dots', 'heat'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
              {v === 'dots' ? 'Dots' : 'Heat map'}
            </button>
          ))}
        </div>
        <label className="small">Target{' '}
          <select aria-label="Target" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="all">All darts</option>
            {all.perTarget.map((t) => <option key={t.aim} value={t.aim}>{t.aim} ({t.darts})</option>)}
          </select>
        </label>
      </div>
      <div className="throw-board">
        <Dartboard readOnly label="Where your darts landed" onDart={() => undefined}>
          {grid && grid.max > 0 && grid.values.map((v, k) => v > grid.max * 0.04 ? (
            <rect
              key={k} className="heat-cell"
              x={-grid.extent + (k % grid.size) * grid.cell} y={-grid.extent + Math.floor(k / grid.size) * grid.cell}
              width={grid.cell} height={grid.cell} style={{ opacity: 0.15 + 0.75 * (v / grid.max) }}
            />
          ) : null)}
          {view === 'dots' && shown.map((l, i) => (
            <circle key={i} data-testid="landing" cx={l.at.x} cy={-l.at.y} r={3} className={`landing ${l.aim && l.hit === l.aim ? 'on-target' : ''}`} />
          ))}
          {aim && a.bias && (
            <g className="aim-marks">
              <path d={`M${aim.x - 6} ${-aim.y}h12M${aim.x} ${-aim.y - 6}v12`} className="aim-cross" />
              {a.grouping !== null && <circle cx={aim.x + a.bias.x} cy={-(aim.y + a.bias.y)} r={a.grouping} className="grouping" />}
              <line x1={aim.x} y1={-aim.y} x2={aim.x + a.bias.x} y2={-(aim.y + a.bias.y)} className="bias-arrow" />
            </g>
          )}
        </Dartboard>
      </div>
      <p className="muted small">
        {shown.length} darts tapped on the board{a.aimed < shown.length ? `, ${a.aimed} with an exact aim point (big singles and cricket only show on the board)` : ''}.
        {aim && ' Cross: aim point · line: your average offset · circle: your grouping.'}
      </p>
      {a.aimed >= 3 ? (
        <>
          <dl className="throw-stats">
            <div><dt>Distance to aim</dt><dd>{mm(a.meanDistance)}</dd></div>
            <div><dt>Half your darts within</dt><dd>{mm(a.medianDistance)}</dd></div>
            <div><dt>Within 20 mm</dt><dd>{pct(a.within20)}</dd></div>
            <div><dt>Drift</dt><dd>{a.drift ?? (a.aimed >= 5 ? 'no steady drift' : '–')}</dd></div>
            <div><dt>Grouping</dt><dd>{mm(a.grouping)}</dd></div>
            <div><dt>Across the ring</dt><dd>{signed(a.across?.mean ?? null, 'outwards', 'inwards')}{a.across ? ` · ±${a.across.sd.toFixed(0)}` : ''}</dd></div>
            <div><dt>Along the ring</dt><dd>{signed(a.along?.mean ?? null, 'clockwise', 'anticlockwise')}{a.along ? ` · ±${a.along.sd.toFixed(0)}` : ''}</dd></div>
            <div><dt>By dart 1 · 2 · 3</dt><dd>{a.perDart.map((d) => (d === null ? '–' : d.toFixed(0))).join(' · ')} mm</dd></div>
          </dl>
          <p className="muted small">Drift is where you land on average (move your aim or fix the release); grouping is how tight you are around that point (the throw itself).</p>
          {a.tips.length > 0 && <ul className="reasons-list">{a.tips.map((t) => <li key={t}>{t}</li>)}</ul>}
          {target === 'all' && a.perTarget.length > 1 && (
            <div className="table-wrap">
              <table className="compact">
                <thead><tr><th>Target</th><th>Darts</th><th>Hit</th><th>Distance</th><th>Offset</th></tr></thead>
                <tbody>
                  {a.perTarget.slice(0, 8).map((t) => (
                    <tr key={t.aim}>
                      <td>{t.aim}</td><td>{t.darts}</td><td>{pct(t.hitRate)}</td><td>{mm(t.meanDistance)}</td>
                      <td>{`${t.bias.y < 0 ? '↓' : '↑'}${Math.abs(t.bias.y).toFixed(0)} ${t.bias.x < 0 ? '←' : '→'}${Math.abs(t.bias.x).toFixed(0)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : <p className="muted small">Distance and drift show up once a few darts have a known aim.</p>}
    </section>
  );
}
