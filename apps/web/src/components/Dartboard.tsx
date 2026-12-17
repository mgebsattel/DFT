import { useRef, useState, type ReactNode } from 'react';
import { BULL, CLOCKWISE, D, MISS, OUTER_BULL, RADII, S, T, label, segmentAt, type Segment } from '@dft/core';

export interface LandingPoint { readonly x: number; readonly y: number }

export interface DartboardProps {
  /** Called with the segment label ("T20", "25", "Bull", "Miss") and where the dart landed in board mm. */
  onDart(label: string, at: LandingPoint): void;
  /** Recent darts to show as dots. */
  marks?: readonly LandingPoint[];
  disabled?: boolean;
  /** Zoom-to-tap: the first tap zooms in around that spot, the second records the exact landing point. */
  zoom?: boolean;
  /** A picture of the board, not an input (results, heat maps). */
  readOnly?: boolean;
  /** Extra SVG drawn on top, in board mm with SVG y pointing down. */
  children?: ReactNode;
  label?: string;
}

const VIEW = 200; // board mm shown from the centre (numbers sit outside the double)
/** Width of the zoomed window in mm: about 4.5× magnification, so a treble or double ring is ~30 px on a phone. */
const ZOOM_SPAN = 90;
const STEP = Math.PI / 10;

function polar(r: number, a: number): [number, number] {
  return [r * Math.sin(a), -r * Math.cos(a)]; // SVG y points down
}

function sector(r1: number, r2: number, a: number): string {
  const [x1, y1] = polar(r2, a - STEP / 2);
  const [x2, y2] = polar(r2, a + STEP / 2);
  const [x3, y3] = polar(r1, a + STEP / 2);
  const [x4, y4] = polar(r1, a - STEP / 2);
  return `M${x1} ${y1} A${r2} ${r2} 0 0 1 ${x2} ${y2} L${x3} ${y3} A${r1} ${r1} 0 0 0 ${x4} ${y4} Z`;
}

interface Area { seg: Segment; name: string; d: string; fill: string; centre: LandingPoint }

const AREAS: Area[] = (() => {
  const out: Area[] = [];
  CLOCKWISE.forEach((n, i) => {
    const a = i * STEP;
    const dark = i % 2 === 0;
    const ring = (seg: Segment, r1: number, r2: number, fill: string, name = label(seg)) => {
      const [cx, cy] = polar((r1 + r2) / 2, a);
      out.push({ seg, name, d: sector(r1, r2, a), fill, centre: { x: cx, y: -cy } });
    };
    ring(S(n), RADII.outerBull, RADII.trebleIn, dark ? 'var(--board-dark)' : 'var(--board-light)', `S${n} inner`);
    ring(T(n), RADII.trebleIn, RADII.trebleOut, dark ? 'var(--board-red)' : 'var(--board-green)');
    ring(S(n), RADII.trebleOut, RADII.doubleIn, dark ? 'var(--board-dark)' : 'var(--board-light)');
    ring(D(n), RADII.doubleIn, RADII.doubleOut, dark ? 'var(--board-red)' : 'var(--board-green)');
  });
  return out;
})();

/** Tap where the dart landed. The tap position is recorded, which lets the app learn your scatter and aim bias. */
export function Dartboard({ onDart, marks = [], disabled, readOnly, zoom, children, label: name = 'Dartboard' }: DartboardProps) {
  const svg = useRef<SVGSVGElement>(null);
  /** Centre of the zoomed window in board mm (y up), or null when showing the whole board. */
  const [focus, setFocus] = useState<LandingPoint | null>(null);
  const scale = focus ? ZOOM_SPAN / (2 * VIEW) : 1;

  /** Board mm of a pointer event; falls back to the area's centre where the browser can't map it (tests). */
  function point(e: React.MouseEvent, fallback: LandingPoint): LandingPoint {
    const el = svg.current;
    const ctm = el?.getScreenCTM?.();
    if (!el || !ctm || !('createSVGPoint' in el) || (e.clientX === 0 && e.clientY === 0)) return fallback;
    const p = el.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const q = p.matrixTransform(ctm.inverse());
    return { x: q.x, y: -q.y };
  }

  function hit(e: React.MouseEvent, fallback: LandingPoint, keyboard = false) {
    if (disabled) return;
    const at = point(e, fallback);
    if (zoom && !focus && !keyboard) {
      // First tap: zoom in around it (kept inside the board's square).
      const lim = VIEW - ZOOM_SPAN / 2;
      setFocus({ x: Math.max(-lim, Math.min(lim, at.x)), y: Math.max(-lim, Math.min(lim, at.y)) });
      return;
    }
    setFocus(null);
    const seg = segmentAt(at.x, at.y);
    onDart(seg === MISS ? 'Miss' : label(seg), { x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 });
  }

  const press = (fallback: LandingPoint) => readOnly ? { 'aria-hidden': true } : ({
    role: 'button',
    tabIndex: -1,
    onClick: (e: React.MouseEvent) => hit(e, fallback),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hit({ clientX: 0, clientY: 0 } as React.MouseEvent, fallback, true); }
    },
  });

  const named = (n: string) => (readOnly ? {} : { 'aria-label': n });
  return (
    <div className={`dartboard ${disabled ? 'disabled' : ''} ${readOnly ? 'static' : ''}`} role={readOnly ? 'img' : 'group'} aria-label={name}>
      <svg
        ref={svg}
        viewBox={focus ? `${focus.x - ZOOM_SPAN / 2} ${-focus.y - ZOOM_SPAN / 2} ${ZOOM_SPAN} ${ZOOM_SPAN}` : `${-VIEW} ${-VIEW} ${2 * VIEW} ${2 * VIEW}`}
        className={focus ? 'zoomed' : undefined}
      >
        <circle r={VIEW} fill="var(--board-surround)" {...named('Miss')} {...press({ x: 0, y: 185 })} />
        {AREAS.map((a) => (
          <path key={a.name} d={a.d} fill={a.fill} {...named(a.name)} {...press(a.centre)} />
        ))}
        <circle r={RADII.outerBull} fill="var(--board-green)" {...named(label(OUTER_BULL))} {...press({ x: 0, y: 11 })} />
        <circle r={RADII.bull} fill="var(--board-red)" {...named(label(BULL))} {...press({ x: 0, y: 0 })} />
        {CLOCKWISE.map((n, i) => {
          const [x, y] = polar(185, i * STEP);
          return <text key={n} x={x} y={y} className="board-number" style={focus ? { fontSize: `${15 * scale}px` } : undefined} textAnchor="middle" dominantBaseline="central" aria-hidden>{n}</text>;
        })}
        {marks.map((m, i) => (
          <circle key={i} cx={m.x} cy={-m.y} r={4 * scale} className="board-mark" style={{ opacity: 0.4 + (0.6 * (i + 1)) / marks.length }} aria-hidden />
        ))}
        {children}
      </svg>
      {focus && (
        <div className="zoom-bar" role="status" aria-label="Zoomed">
          <span className="small">Tap exactly where the dart landed</span>
          <button type="button" className="ghost small" onClick={() => setFocus(null)} aria-label="Cancel zoom">Cancel</button>
        </div>
      )}
    </div>
  );
}
