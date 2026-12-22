import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_TARGETS, CLOCKWISE, RADII, aimPoint, checkoutAimMap, checkoutSolver, label, pointAt, pointsAimMap, segmentAt,
  type AimMap as Map2D, type Segment,
} from '@dft/core';
import { useSettings } from '../../app/profile';
import { modelOf } from '../../app/plan';
import { Segmented } from '../checkout-trainer/TrainerSetup';

type Kind = 'points' | 'finish';
const pct = (v: number) => (v > 0 && v < 0.01 ? '<1%' : `${Math.round(v * 100)}%`);
const T20 = ALL_TARGETS.find((t) => t.ring === 'T' && t.number === 20)!;

/**
 * Sequential ramp, one hue (amber) from dark to bright: low values sink into the dark surface, the best spots glow.
 * t in 0..1.
 */
function ramp(t: number): [number, number, number] {
  const h = 42 / 360, s = 0.25 + 0.7 * t, l = 0.1 + 0.55 * t;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (x: number) => {
    x = (x + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** Where to aim (phase 26): the board coloured by what a dart aimed at each spot is worth with your scatter. */
export function AimMap() {
  const [settings] = useSettings();
  const [kind, setKind] = useState<Kind>('points');
  const [scoreText, setScoreText] = useState('40');
  const [darts, setDarts] = useState('3');
  const score = Number(scoreText);
  const valid = kind === 'points' || (Number.isInteger(score) && score >= 2 && score <= 170);
  const model = useMemo(() => (settings ? modelOf(settings) : null), [settings]);
  const outRule = settings?.outRule ?? 'double';
  const map = useMemo(() => {
    if (!model || !valid) return null;
    return kind === 'points' ? pointsAimMap(model.spec) : checkoutAimMap(model, score, Number(darts), outRule);
  }, [model, kind, score, darts, outRule, valid]);
  if (!settings || !model) return <div className="page"><p className="muted">Loading…</p></div>;

  const spec = model.spec;
  const measured = settings.skillSource === 'calibrated';
  const bias = Math.hypot(spec.bx, spec.by);
  const unit = kind === 'points' ? 'per dart' : 'to check out';
  const fmt = (v: number) => (kind === 'points' ? v.toFixed(1) : pct(v));
  // The usual named aim to compare with: T20 for points, the engine's best target for a finish.
  const ref: Segment | null = !map ? null : kind === 'points' ? T20 : checkoutSolver(model, outRule).state(score, Number(darts)).aim;

  return (
    <div className="page aim-page">
      <h1>Where to aim</h1>
      <p className="muted">The board coloured by what a dart aimed at each spot is worth with your scatter: brighter is better. Tap the board to read any spot.</p>
      <div className="trend-filters">
        <Segmented value={kind} options={[['points', 'Points'], ['finish', 'Finish']]} onChange={(v) => setKind(v as Kind)} />
        {kind === 'finish' && (
          <div className="row aim-finish">
            <label className="field-inline">Score <input type="text" inputMode="numeric" aria-label="Score" value={scoreText} onChange={(e) => setScoreText(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
            <Segmented value={darts} options={[['1', '1 dart'], ['2', '2 darts'], ['3', '3 darts']]} onChange={setDarts} />
          </div>
        )}
      </div>
      {!map ? <p className="muted">Enter a score from 2 to 170.</p> : (
        <>
          <section className="card" aria-label="Your aim map">
            <BestSpot map={map} kind={kind} score={score} darts={Number(darts)} fmt={fmt} unit={unit} ref0={ref} />
            <MapBoard map={map} kind={kind} ref0={ref} fmt={fmt} unit={unit} />
            <p className="muted small">
              {measured ? 'From your measured scatter' : 'From your skill level'}: about ±{Math.round(Math.sqrt(spec.sx * spec.sy))} mm{spec.sx !== spec.sy ? ` (${Math.round(spec.sx)} across, ${Math.round(spec.sy)} up and down)` : ''}.
              {bias >= 3 && ` Your darts land about ${Math.round(bias)} mm ${direction(spec.bx, spec.by)} of where you aim, so the bright area sits that far the other way.`}
              {kind === 'finish' && ' After the first dart the map assumes you play the best route.'}
            </p>
          </section>
          <TopTargets map={map} fmt={fmt} unit={unit} />
        </>
      )}
    </div>
  );
}

function direction(bx: number, by: number): string {
  const v = Math.abs(by) >= 2 ? (by < 0 ? 'low' : 'high') : '';
  const h = Math.abs(bx) >= 2 ? (bx < 0 ? 'left' : 'right') : '';
  return v && h ? `${v} and ${h}` : v || h || 'off';
}

function BestSpot({ map, kind, score, darts, fmt, unit, ref0 }: { map: Map2D; kind: Kind; score: number; darts: number; fmt(v: number): string; unit: string; ref0: Segment | null }) {
  const seg = segmentAt(map.best.x, map.best.y);
  if (map.best.value <= 0) return <p role="status" aria-label="Best spot">No checkout of {score} with {darts} dart{darts === 1 ? '' : 's'}.</p>;
  const refAt = ref0 ? aimPoint(ref0) : null;
  const refValue = refAt ? map.at(refAt.x, refAt.y) : null;
  const same = ref0 === seg && refValue !== null && map.best.value - refValue < (kind === 'points' ? 0.1 : 0.005);
  return (
    <p role="status" aria-label="Best spot">
      Best spot: in <strong>{label(seg)}</strong> (✕ on the map), <strong>{fmt(map.best.value)}</strong> {unit}
      {kind === 'points' ? ` (${Math.round(map.best.value * 3)} per visit)` : ` ${score} with ${darts} dart${darts === 1 ? '' : 's'}`}.
      {ref0 && refValue !== null && !same && ` The middle of ${label(ref0)} (○) gives ${fmt(refValue)}.`}
      {same && ' That is the middle of the bed: aim straight at it.'}
    </p>
  );
}

function MapBoard({ map, kind, ref0, fmt, unit }: { map: Map2D; kind: Kind; ref0: Segment | null; fmt(v: number): string; unit: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [probe, setProbe] = useState<{ x: number; y: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const lo = kind === 'points' ? map.min : 0;
  const hi = map.max;
  useEffect(() => {
    const c = document.createElement('canvas');
    c.width = c.height = map.size;
    let ctx: CanvasRenderingContext2D | null = null;
    try { ctx = c.getContext('2d'); } catch { ctx = null; }
    if (!ctx) { setUrl(null); return; }
    const img = ctx.createImageData(map.size, map.size);
    for (let k = 0; k < map.values.length; k++) {
      const v = map.values[k]!;
      if (Number.isNaN(v)) continue;
      const [r, g, b] = ramp(hi > lo ? (v - lo) / (hi - lo) : 0);
      img.data[4 * k] = r; img.data[4 * k + 1] = g; img.data[4 * k + 2] = b; img.data[4 * k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    setUrl(c.toDataURL());
  }, [map, lo, hi]);

  const R = map.radius;
  const half = map.step / 2;
  const toBoard = (e: React.PointerEvent) => {
    const el = svg.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 400 - 200;
    const y = -(((e.clientY - r.top) / r.height) * 400 - 200);
    return Math.hypot(x, y) <= R ? { x, y } : null;
  };
  const probeValue = probe ? map.at(probe.x, probe.y) : null;
  const refAt = ref0 ? aimPoint(ref0) : null;
  const best = map.best;
  return (
    <div className="aim-map">
      <svg
        ref={svg} viewBox="-200 -200 400 400" role="img"
        aria-label={`Where to aim map: best spot in ${label(segmentAt(best.x, best.y))}, ${fmt(best.value)} ${unit}`}
        onPointerDown={(e) => setProbe(toBoard(e))}
        onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) setProbe(toBoard(e)); }}
      >
        <circle r={200} fill="var(--board-surround)" />
        <clipPath id="aim-clip"><circle r={R} /></clipPath>
        {url && <image href={url} x={-R - half} y={-R - half} width={2 * R + 2 * half} height={2 * R + 2 * half} clipPath="url(#aim-clip)" preserveAspectRatio="none" style={{ imageRendering: 'auto' }} />}
        <g className="aim-wires" aria-hidden>
          {[RADII.bull, RADII.outerBull, RADII.trebleIn, RADII.trebleOut, RADII.doubleIn, RADII.doubleOut].map((r) => <circle key={r} r={r} />)}
          {CLOCKWISE.map((_, i) => {
            const a = ((i + 0.5) * Math.PI) / 10;
            return <line key={i} x1={RADII.outerBull * Math.sin(a)} y1={-RADII.outerBull * Math.cos(a)} x2={R * Math.sin(a)} y2={-R * Math.cos(a)} />;
          })}
        </g>
        {CLOCKWISE.map((n) => { const p = pointAt(n, 186); return <text key={n} x={p.x} y={-p.y} className="board-number" textAnchor="middle" dominantBaseline="central" aria-hidden>{n}</text>; })}
        {refAt && <circle cx={refAt.x} cy={-refAt.y} r={6} className="aim-ref" aria-hidden />}
        <g className="aim-best" aria-hidden transform={`translate(${best.x} ${-best.y})`}>
          <path d="M-7 -7 L7 7 M-7 7 L7 -7" className="halo" />
          <path d="M-7 -7 L7 7 M-7 7 L7 -7" />
        </g>
        {probe && <circle cx={probe.x} cy={-probe.y} r={4} className="aim-probe" aria-hidden />}
      </svg>
      <div className="aim-legend" aria-hidden>
        <span>{fmt(lo)}</span>
        <span className="aim-ramp" style={{ background: `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${ramp(t).map(Math.round).join(',')})`).join(',')})` }} />
        <span>{fmt(hi)} {unit}</span>
      </div>
      <p className="small aim-readout" aria-live="polite">
        {probe && probeValue !== null ? <>Aim here (in {label(segmentAt(probe.x, probe.y))}): <strong>{fmt(probeValue)}</strong> {unit}</> : <span className="muted">Tap or drag on the board to read a spot.</span>}
      </p>
    </div>
  );
}

function TopTargets({ map, fmt, unit }: { map: Map2D; fmt(v: number): string; unit: string }) {
  const rows = ALL_TARGETS.filter((t) => t.ring !== 'MISS')
    .map((t) => { const p = aimPoint(t); return { t, v: map.at(p.x, p.y) ?? 0 }; })
    .sort((a, b) => b.v - a.v)
    .slice(0, 6);
  return (
    <section className="card" aria-label="Best targets">
      <h2>Best targets to aim at</h2>
      <table className="band-table" aria-label="Best targets">
        <thead><tr><th scope="col">Aim at the middle of</th><th scope="col">{unit === 'per dart' ? 'Points per dart' : 'Chance to check out'}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={label(r.t)}><th scope="row">{label(r.t)}</th><td>{fmt(r.v)}</td></tr>)}
        </tbody>
      </table>
      <p className="muted small">Big singles are read at the outer single. The map above shows the spots in between.</p>
    </section>
  );
}
