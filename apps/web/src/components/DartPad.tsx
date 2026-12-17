import { useState } from 'react';

type Modifier = 'S' | 'D' | 'T';
const NUMBERS = Array.from({ length: 20 }, (_, i) => i + 1);

export interface DartPadProps {
  /** Called with a label like "T20", "D16", "S5", "25", "Bull", "Miss". */
  onDart(label: string): void;
  onUndo?: () => void;
  undoLabel?: string;
  disabled?: boolean;
}

/** Fast dart entry: pick Single/Double/Treble, then the number. Resets to Single after each dart. */
export function DartPad({ onDart, onUndo, undoLabel = 'Undo', disabled }: DartPadProps) {
  const [mod, setMod] = useState<Modifier>('S');
  const hit = (label: string) => {
    onDart(label);
    setMod('S');
  };
  return (
    <div className={`dartpad mod-${mod}`} aria-label="Dart input">
      <div className="dartpad-mods" role="group" aria-label="Ring">
        {(['S', 'D', 'T'] as const).map((m) => (
          <button
            key={m}
            type="button"
            className={`mod ${mod === m ? 'on' : ''}`}
            aria-pressed={mod === m}
            disabled={disabled}
            onClick={() => setMod(mod === m && m !== 'S' ? 'S' : m)}
          >
            {{ S: 'Single', D: 'Double', T: 'Treble' }[m]}
          </button>
        ))}
      </div>
      <div className="dartpad-numbers">
        {NUMBERS.map((n) => (
          <button key={n} type="button" disabled={disabled} aria-label={`${mod}${n}`} onClick={() => hit(`${mod}${n}`)}>
            {n}
          </button>
        ))}
      </div>
      <div className="dartpad-extra">
        <button type="button" disabled={disabled} onClick={() => hit('25')}>25</button>
        <button type="button" disabled={disabled} className="bull" onClick={() => hit('Bull')}>Bull</button>
        <button type="button" disabled={disabled} className="miss" onClick={() => hit('Miss')}>Miss</button>
        {onUndo && <button type="button" disabled={disabled} className="undo" onClick={onUndo}>{undoLabel}</button>}
      </div>
    </div>
  );
}
