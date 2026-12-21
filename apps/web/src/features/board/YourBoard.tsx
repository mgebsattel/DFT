import { useMemo, useState } from 'react';
import { MODE_REGISTRY, addDays, analyseThrows, boardPicture, landingsIn, type TargetPicture } from '@dft/modes';
import { Dartboard } from '../../components/Dartboard';
import { today } from '../../app/plan';
import { dayOf, useSessions } from '../../app/progress';
import { Segmented } from '../checkout-trainer/TrainerSetup';

type PeriodKey = 'all' | '30' | '7';
const PERIODS: [PeriodKey, string][] = [['all', 'All time'], ['30', 'Last 30 days'], ['7', 'Last 7 days']];
const MODE_NAMES: Record<string, string> = { ...Object.fromEntries(MODE_REGISTRY.map((m) => [m.id, m.name])) };
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** One sentence per target: "T20: you land 6 mm low, 4 mm left on average · half your darts in the ellipse · 23% in the bed". */
function sentence(t: TargetPicture): string {
  const miss = t.drift ? `you land ${t.drift} on average` : 'no steady miss in one direction';
  const shape = t.ellipse.rx > 1.3 * t.ellipse.ry ? `, spread ${t.ellipse.rx.toFixed(0)} × ${t.ellipse.ry.toFixed(0)} mm` : `, spread ${t.ellipse.rx.toFixed(0)} mm`;
  return `${t.aim}: ${miss}${shape} · ${pct(t.hitRate)} in the bed (${t.darts} darts)`;
}

/** Your board (phase 22): where your darts land for each target, with your average miss and spread as an ellipse. */
export function YourBoard() {
  const sessions = useSessions();
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [mode, setMode] = useState('all');
  const [target, setTarget] = useState('all');
  const now = today();

  const ls = useMemo(() => {
    if (!sessions) return null;
    const p = period === 'all' ? null : { from: addDays(now, -(Number(period) - 1)), to: now };
    return landingsIn(sessions, { dayOf, period: p, modes: mode === 'all' ? null : [mode] });
  }, [sessions, period, mode, now]);
  const modes = useMemo(() => [...new Set((sessions ?? []).map((s) => s.modeId))].filter((m) => MODE_NAMES[m]), [sessions]);
  const pic = useMemo(() => (ls ? boardPicture(ls) : []), [ls]);
  if (!ls) return <div className="page"><p className="muted">Loading…</p></div>;

  const one = target === 'all' ? null : pic.find((t) => t.aim === target) ?? null;
  const dots = one ? ls.filter((l) => l.aim === one.aim) : [];
  const all = analyseThrows(ls);
  const shown = one ? [one] : pic;
  // A single target: zoom to it, wide enough for its ellipse and dots.
  const win = one ? { x: one.aimPoint.x, y: one.aimPoint.y, span: Math.min(400, Math.max(80, 2.6 * (Math.hypot(one.bias.x, one.bias.y) + one.ellipse.rx) + 20)) } : null;

  return (
    <div className="page board-page">
      <h1>Your board</h1>
      <p className="muted">Where your darts land for each target you aim at: the cross is the aim point, the line your average miss, and half your darts land inside the ellipse. From every dart entered on the board.</p>
      <div className="trend-filters">
        <Segmented value={period} options={PERIODS} onChange={(v) => setPeriod(v as PeriodKey)} />
        <label className="small">Mode{' '}
          <select aria-label="Mode" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="all">All modes</option>
            {modes.map((m) => <option key={m} value={m}>{MODE_NAMES[m]}</option>)}
          </select>
        </label>
        <label className="small">Target{' '}
          <select aria-label="Target" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="all">All targets</option>
            {pic.map((t) => <option key={t.aim} value={t.aim}>{t.aim} ({t.darts})</option>)}
          </select>
        </label>
      </div>

      <section aria-label="Your board" className="your-board">
        {ls.length === 0 ? (
          <p className="muted">No darts entered on the board in this period and mode. Choose "Board" as the input while you play to see them here.</p>
        ) : (
          <>
            <div className="throw-board">
              <Dartboard readOnly window={win} label={one ? `Your darts at ${one.aim}` : 'Your spread at every target'} onDart={() => undefined}>
                {dots.map((l, i) => <circle key={i} data-testid="landing" cx={l.at.x} cy={-l.at.y} r={win ? win.span / 90 : 3} className={`landing ${l.hit === l.aim ? 'on-target' : ''}`} />)}
                {shown.map((t) => <TargetMarks key={t.aim} t={t} unit={win ? win.span / 400 : 1} />)}
              </Dartboard>
            </div>
            {pic.length === 0 ? (
              <p className="muted small">Targets show up with {5} darts aimed at a treble, double or the bull ({all.positioned} darts on the board so far; big singles have no exact aim point).</p>
            ) : (
              <ul className="board-targets">
                {shown.map((t) => (
                  <li key={t.aim}>
                    <button type="button" className="ghost small" onClick={() => setTarget(one ? 'all' : t.aim)} aria-label={one ? 'Show all targets' : `Show ${t.aim}`}>{one ? 'All' : t.aim}</button>
                    <span>{sentence(t)}</span>
                  </li>
                ))}
              </ul>
            )}
            {!one && all.drift && <p className="small">Across all targets you land <strong>{all.drift}</strong> on average.</p>}
            <p className="muted small"><a href="#/insights">More about your throw in Insights →</a></p>
          </>
        )}
      </section>
    </div>
  );
}

/** Aim cross, average-miss line and spread ellipse for one target (SVG y down). */
function TargetMarks({ t, unit }: { t: TargetPicture; unit: number }) {
  const { x, y } = t.aimPoint;
  const e = t.ellipse;
  const c = 11 * unit; // about 3% of the board's width on screen, at any zoom
  return (
    <g className="target-marks" aria-hidden>
      {/* A dark ring under the gold line, so it reads on cream, black, red and green alike. */}
      <ellipse className="spread-ellipse-halo" cx={e.cx} cy={-e.cy} rx={e.rx} ry={e.ry} transform={`rotate(${e.angle} ${e.cx} ${-e.cy})`} />
      <ellipse className="spread-ellipse" cx={e.cx} cy={-e.cy} rx={e.rx} ry={e.ry} transform={`rotate(${e.angle} ${e.cx} ${-e.cy})`} />
      <line className="bias-halo" x1={x} y1={-y} x2={x + t.bias.x} y2={-(y + t.bias.y)} />
      <line className="bias-arrow" x1={x} y1={-y} x2={x + t.bias.x} y2={-(y + t.bias.y)} />
      <path className="aim-cross-halo" d={`M${x - c} ${-y}h${2 * c}M${x} ${-y - c}v${2 * c}`} />
      <path className="aim-cross" d={`M${x - c} ${-y}h${2 * c}M${x} ${-y - c}v${2 * c}`} />
    </g>
  );
}
