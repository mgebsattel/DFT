import { MODE_REGISTRY, type ModeInfo } from '@dft/modes';
import { navigate } from '../app/router';

/** Where each mode starts: its own setup screen. */
export function modePath(id: string): string {
  if (id === 'checkout-drill') return 'train';
  if (id === 'setup-drill') return 'setup-train';
  return `play/${id}`;
}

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
