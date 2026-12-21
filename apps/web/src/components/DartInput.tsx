import { useState } from 'react';
import { useSettings } from '../app/profile';
import { DartPad } from './DartPad';
import { Dartboard, type LandingPoint } from './Dartboard';

export interface DartInputProps {
  onDart(label: string, at?: LandingPoint): void;
  onUndo?: () => void;
  disabled?: boolean;
  /** Overrides the zoom-to-tap setting (e.g. off while picking an aim, where the segment is enough). */
  zoom?: boolean;
  /** Dots where you tapped (off when the tap is an aim, not where the dart landed). */
  showMarks?: boolean;
}

/** Dart entry: number pad or dartboard (remembered in the settings). The board also records where darts landed. */
export function DartInput({ onDart, onUndo, disabled, zoom: zoomOverride, showMarks = true }: DartInputProps) {
  const [settings, save] = useSettings();
  const [marks, setMarks] = useState<LandingPoint[]>([]);
  const mode = settings?.dartInput ?? 'pad';
  const choose = (m: 'pad' | 'board') => settings && void save({ ...settings, dartInput: m });
  const zoom = zoomOverride ?? zoomOn(settings?.boardZoom);
  return (
    <div className="dart-input">
      <div className="segmented small" role="radiogroup" aria-label="Input">
        {(['pad', 'board'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => choose(m)}>
            {m === 'pad' ? 'Pad' : 'Board'}
          </button>
        ))}
      </div>
      {mode === 'board' ? (
        <>
          {zoomOverride === undefined && <label className="check small zoom-toggle">
            <input type="checkbox" checked={zoom} onChange={(e) => settings && void save({ ...settings, boardZoom: e.target.checked ? 'on' : 'off' })} /> Zoom to tap
          </label>}
          <Dartboard
            zoom={zoom}
            disabled={disabled}
            marks={showMarks ? marks : []}
            onDart={(l, at) => { setMarks((m) => [...m.slice(-2), at]); onDart(l, at); }}
          />
          {onUndo && (
            <div className="row actions">
              <button type="button" disabled={disabled} onClick={() => { setMarks((m) => m.slice(0, -1)); onUndo(); }}>Undo</button>
            </div>
          )}
        </>
      ) : (
        <DartPad onDart={(l) => onDart(l)} onUndo={onUndo} disabled={disabled} />
      )}
    </div>
  );
}

/** 'auto' (default): zoom on touch screens, where a finger can't hit a 8 mm ring exactly; off with a mouse. */
export function zoomOn(setting: 'auto' | 'on' | 'off' | undefined): boolean {
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}
