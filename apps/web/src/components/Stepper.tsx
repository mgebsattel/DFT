import { useEffect, useRef } from 'react';

export interface StepperProps {
  /** The number shown; null = empty (shows `placeholder`). */
  value: number | null;
  onChange(v: number | null): void;
  /** Accessible name of the number box; the buttons are "<label>: one less / one more" unless named. */
  label: string;
  min?: number;
  max?: number;
  step?: number;
  /** Where − / + start from when the box is empty. */
  emptyStart?: number;
  /** Typing an empty box gives null (e.g. "∞" rounds); otherwise it gives NaN, which the form shows as an error. */
  allowEmpty?: boolean;
  placeholder?: string;
  lessLabel?: string;
  moreLabel?: string;
  wide?: boolean;
  invalid?: boolean;
}

const HOLD_DELAY = 400;
const HOLD_EVERY = 70;

/**
 * A number box between − and + buttons, in one control. Typing works as in a plain number box; the buttons step
 * and clamp to min/max, and keep stepping (faster) while held.
 */
export function Stepper({
  value, onChange, label, min = -Infinity, max = Infinity, step = 1, emptyStart, allowEmpty, placeholder, lessLabel, moreLabel, wide, invalid,
}: StepperProps) {
  const current = useRef(value);
  current.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => stop, []);

  const bump = (dir: 1 | -1) => {
    const v = current.current;
    const base = v === null || !Number.isFinite(v) ? (emptyStart ?? (dir > 0 ? min : max)) - dir * step : v;
    const next = Math.min(max, Math.max(min, Math.round((base + dir * step) / step) * step));
    if (next !== v) onChange(next);
  };
  /** Pointer held: step once now, then repeat, faster after a while. */
  const hold = (dir: 1 | -1) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stop();
    bump(dir);
    let n = 0;
    const again = () => { bump(dir); n++; timer.current = setTimeout(again, n > 15 ? HOLD_EVERY / 2 : HOLD_EVERY); };
    timer.current = setTimeout(again, HOLD_DELAY);
  };
  const atMin = value !== null && value <= min;
  const atMax = value !== null && value >= max;
  return (
    <span className={`stepper ${wide ? 'wide' : ''}`}>
      <button
        type="button" aria-label={lessLabel ?? `${label}: one less`} disabled={atMin}
        onPointerDown={hold(-1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
        // Keyboard and assistive tech (no pointer): one step per click.
        onClick={(e) => { if (e.detail === 0) bump(-1); }}
      >−</button>
      <input
        type="number" inputMode="numeric" aria-label={label} min={Number.isFinite(min) ? min : undefined} max={Number.isFinite(max) ? max : undefined} step={step}
        value={value === null || Number.isNaN(value) ? '' : value} placeholder={placeholder} aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value === '' ? (allowEmpty ? null : NaN) : Number(e.target.value))}
      />
      <button
        type="button" aria-label={moreLabel ?? `${label}: one more`} disabled={atMax}
        onPointerDown={hold(1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
        onClick={(e) => { if (e.detail === 0) bump(1); }}
      >+</button>
    </span>
  );
}
