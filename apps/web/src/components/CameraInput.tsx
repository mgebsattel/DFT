import { useEffect, useRef, useState } from 'react';
import type { ThrowSpec } from '@dft/core';
import { missedDarts, scorerDart } from '@dft/modes';
import type { Settings } from '@dft/storage';
import { useSettings } from '../app/profile';
import { scorerStatusText, useScorer } from '../app/scorer';
import { DartPad } from './DartPad';
import { Dartboard, type LandingPoint } from './Dartboard';

type Action = { readonly kind: 'dart'; readonly hit: string; readonly at?: LandingPoint } | { readonly kind: 'undo' };

export interface CameraInputProps {
  onDart(label: string, at?: LandingPoint): void;
  onUndo?: () => void;
  disabled?: boolean;
  /** Where you aim next: sent to the scorer, and where the simulated scorer throws. */
  target?: string;
}

/** Your scatter for the simulated scorer. */
export function specOf(s: Settings | null): ThrowSpec {
  const sigma = s?.throwSigma ?? 17;
  return s?.throwSpec ?? { sx: sigma, sy: sigma, bx: 0, by: 0 };
}

/**
 * Darts from the camera scorer (phase 29): each dart it sees is recorded with its position. You can correct the
 * last dart, and when the darts are pulled out before three were seen, add the missing ones as misses.
 */
export function CameraInput({ onDart, onUndo, disabled, target }: CameraInputProps) {
  const scorer = useScorer();
  const [settings] = useSettings();
  const [queue, setQueue] = useState<readonly Action[]>([]);
  const [marks, setMarks] = useState<LandingPoint[]>([]);
  const [missing, setMissing] = useState(0);
  const [check, setCheck] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  // The connection came back during this visit: darts thrown meanwhile may be missing (phase 34).
  const [gap, setGap] = useState(false);
  const link = useRef<'none' | 'up' | 'lost'>('none');
  const seen = useRef(0);
  // Darts that came in while the "only N darts seen" question is open: held until it is answered, so order stays right.
  const [held, setHeld] = useState<readonly Action[]>([]);
  const asking = useRef(0);
  asking.current = missing;
  const live = useRef({ onDart, onUndo, disabled });
  live.current = { onDart, onUndo, disabled };
  const connected = scorer.status === 'connected';

  // Reconnect the saved scorer when camera input opens.
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || !settings) return;
    tried.current = true;
    if (scorer.status === 'off' && settings.scorer) scorer.connect(settings.scorer, specOf(settings));
  }, [settings, scorer]);

  useEffect(() => {
    if (scorer.status === 'connected') {
      if (link.current === 'lost') setGap(true);
      link.current = 'up';
    } else if (link.current === 'up') link.current = 'lost';
  }, [scorer.status]);

  useEffect(() => { if (connected && target) scorer.sendAim(target); }, [connected, target, scorer]);

  // One action per render, so each sees the game state the previous one left (dispatch reads the rendered session).
  useEffect(() => {
    const [a, ...rest] = queue;
    if (!a) return;
    if (a.kind === 'undo') live.current.onUndo?.();
    else live.current.onDart(a.hit, a.at);
    setQueue(rest);
  }, [queue]);

  useEffect(() => scorer.subscribe((m) => {
    if (m.type === 'dart') {
      if (live.current.disabled) { setNote('A dart came in while it was not your turn: ignored.'); return; }
      const d = scorerDart(m);
      const action: Action = { kind: 'dart', hit: d.hit, at: d.at };
      seen.current++;
      setNote(null);
      setMarks((ms) => [...ms.slice(-2), d.at]);
      setCheck(d.check ? d.hit : null);
      if (asking.current > 0) setHeld((h) => [...h, action]);
      else setQueue((q) => [...q, action]);
    } else if (m.type === 'takeout') {
      setGap(false);
      if (asking.current > 0) return; // still waiting for the answer about the last visit
      setMissing(missedDarts(seen.current));
      seen.current = 0;
      setMarks([]);
      setCheck(null);
    } else if (m.type === 'error') setNote(m.message);
  }), [scorer]);

  const answer = (misses: number) => {
    setQueue((q) => [...q, ...Array.from({ length: misses }, () => ({ kind: 'dart' as const, hit: 'Miss' })), ...held]);
    setHeld([]);
    setMissing(0);
  };

  const pullOut = () => {
    if (scorer.source?.source === 'simulated') { scorer.takeout(); return; }
    // A real scorer reports its own takeout; this is the fallback when it missed one.
    setGap(false);
    setMissing(missedDarts(seen.current));
    seen.current = 0;
    setMarks([]);
    setCheck(null);
  };

  return (
    <section className="camera-input" aria-label="Camera">
      <div className="row camera-status">
        <span role="status" aria-label="Scorer" className={`small ${connected ? 'ok' : 'muted'}`}>{scorerStatusText(scorer)}</span>
        <a className="small" href="#/camera">{connected ? 'Camera settings' : 'Set up camera'}</a>
      </div>
      <Dartboard readOnly marks={marks} onDart={() => {}} label="Darts seen by the camera" />
      {check && !correcting && <p className="small warn" role="note">Check this dart: the camera read it as {check}, but isn't sure.</p>}
      {gap && <p className="small warn" role="note">The connection was lost for a moment. Check that all darts of this visit are in.</p>}
      {note && <p className="small muted">{note}</p>}
      {missing > 0 && !correcting && (
        <div className="camera-missing" role="group" aria-label="Darts not seen">
          <span className="small">Only {3 - missing} {3 - missing === 1 ? 'dart' : 'darts'} seen. Did {missing === 1 ? 'the last one' : 'the others'} miss or bounce out?</span>
          {held.length > 0 && <span className="small muted">{held.length} new {held.length === 1 ? 'dart waits' : 'darts wait'} for your answer.</span>}
          <div className="row actions">
            <button type="button" disabled={disabled} onClick={() => answer(missing)}>
              {missing === 1 ? 'Add a miss' : `Add ${missing} misses`}
            </button>
            <button type="button" onClick={() => answer(0)}>No, the visit was over</button>
          </div>
        </div>
      )}
      {correcting ? (
        <div className="camera-correct">
          <p className="small">What was the last dart really?</p>
          <DartPad
            disabled={disabled}
            onDart={(l) => { setQueue((q) => [...q, { kind: 'undo' }, { kind: 'dart', hit: l }]); setCorrecting(false); setCheck(null); setMarks((ms) => ms.slice(0, -1)); }}
          />
          <div className="row actions"><button type="button" onClick={() => setCorrecting(false)}>Cancel</button></div>
        </div>
      ) : (
        <div className="row actions">
          {connected && scorer.source?.source === 'simulated' && (
            <button type="button" className="primary" disabled={disabled} onClick={() => scorer.throwDart(target ?? 'T20')}>Throw a dart</button>
          )}
          {connected && <button type="button" disabled={disabled} onClick={pullOut}>Pull darts out</button>}
          {onUndo && <button type="button" disabled={disabled} className={check ? 'primary' : ''} onClick={() => setCorrecting(true)}>Correct last dart</button>}
          {onUndo && <button type="button" disabled={disabled} onClick={() => { setMarks((m) => m.slice(0, -1)); if (seen.current > 0) seen.current--; onUndo(); }}>Undo</button>}
        </div>
      )}
    </section>
  );
}
