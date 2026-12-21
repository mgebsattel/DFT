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
  /** Read-only pictures: show only this square of the board (centre in board mm, y up; span = width in mm). */
  window?: { readonly x: number; readonly y: number; readonly span: number } | null;
  /** Extra SVG drawn on top, in board mm with SVG y pointing down. */
  children?: ReactNode;
  label?: string;
}

const VIEW = 200; // board mm shown from the centre (numbers sit outside the double)
/** Width of the zoomed window in mm: about 4.5× magnification, so a treble or double ring is ~30 px on a phone. */
const ZOOM_SPAN = 90;
const STEP = Math.PI / 10;
/**
 * Touch (phase 19): the marker sits this many screen pixels above the fingertip, so the finger doesn't hide the spot.
 * Press, drag the marker to where the dart is, let go.
 */
const TOUCH_LIFT = 44;
/** Marker radius in board mm at full-board view (scaled with zoom, so it is the same size on screen). */
const MARKER_R = 4.5;
/** A touch screen fires a click after the touch ends: ignore clicks for this long after a touch placed a dart. */
const CLICK_AFTER_TOUCH_MS = 700;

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

/** The board area at a point: its shape to highlight (null off the board) and its name. */
function areaAt(at: LandingPoint): { name: string; shape: { d: string } | { r: number } | null } {
  const r = Math.hypot(at.x, at.y);
  if (r <= RADII.bull) return { name: label(BULL), shape: { r: RADII.bull } };
  if (r <= RADII.outerBull) return { name: label(OUTER_BULL), shape: { r: RADII.outerBull } };
  const seg = segmentAt(at.x, at.y);
  if (seg === MISS) return { name: 'Miss', shape: null };
  const inner = seg.ring === 'S' && r < RADII.trebleIn;
  const area = AREAS.find((a) => a.seg === seg && (seg.ring !== 'S' || a.name.endsWith(' inner') === inner));
  return { name: label(seg), shape: area ? { d: area.d } : null };
}

/** Tap where the dart landed. The tap position is recorded, which lets the app learn your scatter and aim bias. */
export function Dartboard({ onDart, marks = [], disabled, readOnly, zoom, window: win, children, label: name = 'Dartboard' }: DartboardProps) {
  const svg = useRef<SVGSVGElement>(null);
  /** Centre of the zoomed window in board mm (y up), or null when showing the whole board. */
  const [tapFocus, setFocus] = useState<LandingPoint | null>(null);
  const focus: LandingPoint | null = tapFocus ?? (win ? { x: win.x, y: win.y } : null);
  const span = tapFocus ? ZOOM_SPAN : win?.span ?? ZOOM_SPAN;
  const scale = focus ? span / (2 * VIEW) : 1;
  /** Touch in progress: where the marker is (board mm) and which finger. */
  const [aim, setAim] = useState<{ at: LandingPoint; pointer: number } | null>(null);
  const clicksOffUntil = useRef(0);

  /** Board mm of a pointer event; falls back to the area's centre where the browser can't map it (tests). */
  function point(e: React.MouseEvent, fallback: LandingPoint, lift = 0): LandingPoint {
    const el = svg.current;
    const ctm = el?.getScreenCTM?.();
    if (!el || !ctm || !('createSVGPoint' in el) || (e.clientX === 0 && e.clientY === 0)) return fallback;
    const p = el.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY - lift;
    const q = p.matrixTransform(ctm.inverse());
    return { x: q.x, y: -q.y };
  }

  function hit(e: React.MouseEvent, fallback: LandingPoint, keyboard = false) {
    if (disabled || Date.now() < clicksOffUntil.current) return;
    place(point(e, fallback), keyboard);
  }

  /** Record a dart at `at`, or with zoom on and the whole board showing, zoom in around it first. */
  function place(at: LandingPoint, keyboard = false) {
    if (zoom && !tapFocus && !keyboard) {
      // First tap: zoom in around it (kept inside the board's square).
      const lim = VIEW - ZOOM_SPAN / 2;
      setFocus({ x: Math.max(-lim, Math.min(lim, at.x)), y: Math.max(-lim, Math.min(lim, at.y)) });
      return;
    }
    setFocus(null);
    const seg = segmentAt(at.x, at.y);
    onDart(seg === MISS ? 'Miss' : label(seg), { x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 });
  }

  /** Screen pixels between fingertip and marker: TOUCH_LIFT plus one marker diameter, as drawn on this board. */
  const lift = () => {
    const w = svg.current?.getBoundingClientRect().width ?? 0;
    const unitsWide = focus ? span : 2 * VIEW;
    return TOUCH_LIFT + (w > 0 ? (2 * MARKER_R * scale * w) / unitsWide : 0);
  };

  // Touch and pen: press, drag the marker (lifted above the finger), let go to place. A mouse clicks as before.
  const isTouch = (e: React.PointerEvent) => e.pointerType === 'touch' || e.pointerType === 'pen';
  const touchHandlers = (fallback: LandingPoint) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (disabled || !isTouch(e) || aim) return;
      setAim({ at: point(e, fallback, lift()), pointer: e.pointerId });
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!aim || e.pointerId !== aim.pointer) return;
      setAim({ at: point(e, fallback, lift()), pointer: e.pointerId });
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (!aim || e.pointerId !== aim.pointer) return;
      const at = point(e, fallback, lift());
      setAim(null);
      clicksOffUntil.current = Date.now() + CLICK_AFTER_TOUCH_MS;
      place(at);
    },
    onPointerCancel: (e: React.PointerEvent) => { if (aim && e.pointerId === aim.pointer) setAim(null); },
  });

  const press = (fallback: LandingPoint) => readOnly ? { 'aria-hidden': true } : ({
    role: 'button',
    tabIndex: -1,
    onClick: (e: React.MouseEvent) => hit(e, fallback),
    ...touchHandlers(fallback),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hit({ clientX: 0, clientY: 0 } as React.MouseEvent, fallback, true); }
    },
  });

  const named = (n: string) => (readOnly ? {} : { 'aria-label': n });
  return (
    <div className={`dartboard ${disabled ? 'disabled' : ''} ${readOnly ? 'static' : ''}`} role={readOnly ? 'img' : 'group'} aria-label={name}>
      <svg
        ref={svg}
        viewBox={focus ? `${focus.x - span / 2} ${-focus.y - span / 2} ${span} ${span}` : `${-VIEW} ${-VIEW} ${2 * VIEW} ${2 * VIEW}`}
        className={tapFocus ? 'zoomed' : undefined}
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
        {aim && (() => {
          const a = areaAt(aim.at);
          return (
            <g className="aim" aria-hidden pointerEvents="none">
              {a.shape && ('d' in a.shape ? <path className="aim-area" d={a.shape.d} /> : <circle className="aim-area" r={a.shape.r} />)}
              <circle className="aim-dot" cx={aim.at.x} cy={-aim.at.y} r={MARKER_R * scale} />
            </g>
          );
        })()}
        {children}
      </svg>
      {aim && (
        // In the half away from the marker, so it never covers where you're aiming.
        <div className={`aim-label ${aim.at.y > 0 ? 'below' : 'above'}`} role="status" aria-label="Aiming">
          <strong>{areaAt(aim.at).name}</strong> <span className="small">let go to place</span>
        </div>
      )}
      {tapFocus && (
        <div className="zoom-bar" role="status" aria-label="Zoomed">
          <span className="small">Now put the marker exactly where the dart landed</span>
          <button type="button" className="ghost small" onClick={() => setFocus(null)} aria-label="Cancel zoom">Cancel</button>
        </div>
      )}
    </div>
  );
}
