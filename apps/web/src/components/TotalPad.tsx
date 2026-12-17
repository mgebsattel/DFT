import { useState } from 'react';
import { canFinish, isVisitScore, type OutRule } from '@dft/core';

export interface VisitTotal { total: number; darts?: 1 | 2 | 3; bust?: boolean }

export interface TotalPadProps {
  /** Score left before this visit. */
  remaining: number;
  outRule: OutRule;
  onVisit(v: VisitTotal): void;
  onUndo?: () => void;
  disabled?: boolean;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

/** X01: type the points of a whole visit instead of single darts. A checkout asks how many darts it took. */
export function TotalPad({ remaining, outRule, onVisit, onUndo, disabled }: TotalPadProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checkoutDarts, setCheckoutDarts] = useState<(1 | 2 | 3)[] | null>(null);

  const type = (t: string) => { setError(null); setCheckoutDarts(null); setText(t); };
  const send = (v: VisitTotal) => { onVisit(v); type(''); };

  function enter() {
    const total = Number(text || '0');
    if (!isVisitScore(total)) { setError(`${total} can't be scored with three darts.`); return; }
    if (total === remaining) {
      const options = ([1, 2, 3] as const).filter((n) => canFinish(remaining, n, outRule));
      if (!options.length) { setError(`${remaining} can't be checked out.`); return; }
      if (options.length === 1) { send({ total, darts: options[0]! }); return; }
      setCheckoutDarts([...options]);
      return;
    }
    send({ total });
  }

  return (
    <div className="total-pad">
      <div className="total-display" aria-label="Visit total" aria-live="polite">{text || '0'}</div>
      {error && <p className="error" role="alert">{error}</p>}
      {checkoutDarts ? (
        <div className="checkout-darts">
          <span className="muted small">Checkout! Darts used:</span>
          <div className="row actions">
            {checkoutDarts.map((n) => (
              <button key={n} className="primary" onClick={() => send({ total: remaining, darts: n })}>{n === 1 ? '1 dart' : `${n} darts`}</button>
            ))}
            <button className="ghost" onClick={() => type(text)}>Back</button>
          </div>
        </div>
      ) : (
        <>
          <div className="pad-grid total-keys" role="group" aria-label="Visit total keypad">
            {KEYS.map((k) => (
              <button key={k} type="button" disabled={disabled || text.length >= 3} onClick={() => type(text === '0' ? k : text + k)}>{k}</button>
            ))}
            <button type="button" disabled={disabled || !text} onClick={() => type(text.slice(0, -1))} aria-label="Delete">⌫</button>
          </div>
          <div className="row actions">
            <button className="primary" disabled={disabled} onClick={enter}>Enter score</button>
            <button disabled={disabled} onClick={() => send({ total: 0, bust: true })}>Bust</button>
            {onUndo && <button className="ghost" disabled={disabled} onClick={onUndo}>Undo</button>}
          </div>
        </>
      )}
    </div>
  );
}
