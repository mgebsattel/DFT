import { useEffect, useRef, useState } from 'react';
import { scorerUrlProblem, type ScorerMessage } from '@dft/modes';
import { useSettings } from '../../app/profile';
import { scorerStatusText, useScorer } from '../../app/scorer';
import { specOf } from '../../components/CameraInput';

const DEFAULT_URL = 'ws://localhost:8765';

function describe(m: ScorerMessage): string {
  switch (m.type) {
    case 'dart': return `Dart at (${m.x.toFixed(1)}, ${m.y.toFixed(1)}) mm${m.confidence !== undefined ? ` · ${Math.round(m.confidence * 100)}% sure` : ''}`;
    case 'takeout': return 'Darts pulled out';
    case 'hello': return `Hello from ${m.name ?? 'a scorer'}${m.protocol !== undefined ? ` (protocol ${m.protocol})` : ''}`;
    case 'error': return `Error: ${m.message}`;
  }
}

/** Camera scorer setup (phase 29): connect the simulated scorer or one on your network, and watch its messages. */
export function Camera() {
  const scorer = useScorer();
  const [settings, save] = useSettings();
  const [source, setSource] = useState<'simulated' | 'network'>('simulated');
  const [url, setUrl] = useState(DEFAULT_URL);
  const [log, setLog] = useState<{ n: number; text: string }[]>([]);

  useEffect(() => {
    if (!settings?.scorer) return;
    setSource(settings.scorer.source);
    if (settings.scorer.url) setUrl(settings.scorer.url);
  }, [settings]);

  const count = useRef(0);
  useEffect(() => scorer.subscribe((m) => {
    const entry = { n: ++count.current, text: describe(m) };
    setLog((l) => [entry, ...l].slice(0, 12));
  }), [scorer]);

  const problem = source === 'network' ? scorerUrlProblem(url, window.location.protocol) : null;
  const blocked = source === 'network' && !!problem && !/may/.test(problem);
  const live = scorer.status === 'connected' || scorer.status === 'connecting' || scorer.status === 'reconnecting';

  function connect() {
    const chosen = source === 'simulated' ? { source } : { source, url: url.trim() };
    scorer.connect(chosen, specOf(settings));
    void save({ scorer: chosen, dartInput: 'camera' });
  }

  return (
    <div className="page camera">
      <h1>Camera</h1>
      <section className="card" aria-label="Scorer connection">
        <p role="status" aria-label="Scorer" className={scorer.status === 'connected' ? 'ok' : 'muted'}>{scorerStatusText(scorer)}</p>
        <div role="radiogroup" aria-label="Scorer" className="stack">
          <label className="check">
            <input type="radio" name="scorer" checked={source === 'simulated'} onChange={() => setSource('simulated')} /> Simulated (no hardware): darts drawn from your scatter
          </label>
          <label className="check">
            <input type="radio" name="scorer" checked={source === 'network'} onChange={() => setSource('network')} /> Scorer on your network
          </label>
        </div>
        {source === 'network' && (
          <label className="field">
            <span>Scorer address</span>
            <input type="text" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} autoCapitalize="off" />
          </label>
        )}
        {problem && <p role="alert" className="small warn">{problem}</p>}
        <div className="row actions">
          <button type="button" className="primary" disabled={blocked} onClick={connect}>Connect</button>
          {live && <button type="button" onClick={() => scorer.disconnect()}>Disconnect</button>}
        </div>
        <p className="muted small">Connecting makes Camera the dart input. In a game, the Camera input records each dart the scorer sees, with its position.</p>
      </section>
      <section className="card" aria-label="Scorer messages">
        <h2>Messages</h2>
        {log.length ? (
          <ol className="camera-log small">{log.map((l) => <li key={l.n}>{l.text}</li>)}</ol>
        ) : <p className="muted small">Nothing received yet.</p>}
      </section>
      <section className="card" aria-label="About the scorer">
        <h2>Your own scorer</h2>
        <p className="small">The scorer is a program next to the board (cameras on a Raspberry Pi or PC). It sends JSON over a WebSocket:</p>
        <ul className="small">
          <li><code>{'{"type":"dart","x":12.5,"y":101.3,"confidence":0.93}'}</code>: where a dart sits, in mm from the bull centre (x right, y up, 20 at the top)</li>
          <li><code>{'{"type":"takeout"}'}</code>: the darts were pulled out</li>
          <li><code>{'{"type":"hello","name":"…","protocol":1}'}</code> and <code>{'{"type":"error","message":"…"}'}</code></li>
        </ul>
        <p className="small muted">The app sends <code>{'{"type":"aim","target":"T20"}'}</code> before each dart. Without cameras, <code>npm run scorer-sim</code> runs a stand-in at {DEFAULT_URL}.</p>
      </section>
    </div>
  );
}
