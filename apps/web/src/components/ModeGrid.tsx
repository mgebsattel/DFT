import { MODE_REGISTRY, type ModeInfo } from '@dft/modes';
import { modePath } from '../app/describe';
import { navigate } from '../app/router';

/** Cards for the given modes (default: all); planned ones show when they arrive. */
export function ModeGrid({ modes = MODE_REGISTRY }: { modes?: readonly ModeInfo[] }) {
  return (
    <div className="mode-grid">
      {modes.map((m) => (
        <button key={m.id} className={`mode-card ${m.status}`} disabled={m.status !== 'available'} onClick={() => navigate(modePath(m.id))}>
          <span className="mode-name">{m.name}</span>
          <span className="mode-desc">{m.description}</span>
          {m.status === 'planned' && <span className="badge">Coming in phase {m.phase}</span>}
        </button>
      ))}
    </div>
  );
}
