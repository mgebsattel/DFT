import { useState } from 'react';

export type ThrownAt = { x: number; y: number };

export interface OwnAim {
  /** What the next dart is aimed at: your own aim, else the suggestion. */
  readonly aim: string | undefined;
  /** The next pad or board input names the aim, not a landing. */
  readonly picking: boolean;
  /** The fields to store with a dart, or null when this input only named the aim. */
  take(hit: string, at?: ThrownAt): { hit: string; at?: ThrownAt; aim?: string; ownAim?: true } | null;
  /** Back to the suggestion (on undo). */
  reset(): void;
  /** Everything `AimRow` needs. */
  readonly row: AimRowProps;
}

/**
 * What you aimed at with the next dart (X01 since phase 8, every board mode since phase 36): the suggestion, unless you
 * say you went for something else. An own aim is for one dart; the last one stays one tap away. Every screen that
 * suggests an aim must use this: a dart stored with the wrong aim distorts your scatter and doubles for good.
 */
export function useOwnAim(suggested: string | undefined): OwnAim {
  const [own, setOwn] = useState<string | null>(null);
  const [lastOwn, setLastOwn] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const aim = own ?? suggested;
  return {
    aim, picking,
    take(hit, at) {
      if (picking) {
        if (hit !== 'Miss') { setOwn(hit === suggested ? null : hit); if (hit !== suggested) setLastOwn(hit); }
        setPicking(false);
        return null;
      }
      setOwn(null);
      return { hit, ...(at ? { at } : {}), ...(aim ? { aim } : {}), ...(own && own !== suggested ? { ownAim: true as const } : {}) };
    },
    reset() { setOwn(null); setPicking(false); },
    row: {
      aim, own: !!own, suggested, lastOwn, picking,
      onPick: () => setPicking(true), onCancel: () => setPicking(false),
      onUse: (a) => { setOwn(a === suggested ? null : a); setPicking(false); },
    },
  };
}

export interface AimRowProps {
  aim: string | undefined;
  own: boolean;
  suggested: string | undefined;
  lastOwn: string | null;
  picking: boolean;
  onPick(): void;
  onCancel(): void;
  onUse(aim: string): void;
}

/**
 * The row that shows and changes the aim. It sits in the plan box under the route: there the suggestion is already
 * shown, so only your own aim gets a chip (`inHint`). Without a plan it is its own box and names the suggestion too.
 * `secret`: the plan is hidden, so don't name it.
 */
export function AimRow(p: AimRowProps & { inHint: boolean; secret?: boolean }) {
  const repeat = p.inHint && !p.own && !!p.aim && p.aim === p.suggested;
  return (
    <div className={`aim-row ${p.inHint ? '' : 'plan'}`} role="group" aria-label="Aimed at">
      {p.picking ? (
        <div className="row spread grow" role="status" aria-label="Pick your aim">
          <span className="small">Tap the target you went for</span>
          <button type="button" className="ghost small" onClick={p.onCancel}>Cancel</button>
        </div>
      ) : (
        <>
          {repeat ? <span className="muted small aim-ask">Went for something else?</span> : (
            <>
              <span className="muted small">{p.own ? 'Your aim' : 'Aimed at'}</span>
              {p.aim ? <span className={`chip ${p.own ? 'own' : ''}`}>{p.aim}</span> : <span className="muted small">…</span>}
              {!p.own && p.aim && <span className="muted small">suggested</span>}
            </>
          )}
          {p.lastOwn && p.lastOwn !== p.aim && (
            <button type="button" className="ghost small" aria-label={`Aim ${p.lastOwn}`} onClick={() => p.onUse(p.lastOwn!)}>{p.lastOwn}</button>
          )}
          {p.own && p.suggested && <button type="button" className="ghost small" onClick={() => p.onUse(p.suggested!)}>{p.secret ? 'Use the plan' : `Use ${p.suggested}`}</button>}
          <button type="button" className="small" onClick={p.onPick}>Change aim</button>
        </>
      )}
    </div>
  );
}
