import { useEffect, useState } from 'react';
import { label, leaveTable, type LeaveInfo, type StrategyOptions } from '@dft/core';

/** Every leave 2–170, coloured by how good it is to come back to. */
export function LeaveTable({ options }: { options: StrategyOptions }) {
  const key = `${JSON.stringify(options)}|${options.throwModel?.id ?? ""}`;
  // Up to ~1 s with a throw model on a cold cache: compute after the page has painted.
  const [table, setTable] = useState<LeaveInfo[] | null>(null);
  useEffect(() => {
    setTable(null);
    const t = setTimeout(() => setTable(leaveTable(options)), 0);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!table) {
    return (
      <section aria-label="Leave values">
        <h2>Leave values</h2>
        <p className="muted small">Calculating…</p>
      </section>
    );
  }
  const best = Math.max(...table.map((l) => l.value));
  return (
    <section aria-label="Leave values">
      <h2>Leave values</h2>
      <p className="muted small">How good each score is to come back to{options.throwModel ? ' (your chance to check it out in one visit)' : ''}. Green: easy finish; red: hard; faded: no finish.</p>
      <div className="heat" role="list">
        {table.map((l) => (
          <a
            key={l.score}
            role="listitem"
            href={`#/explore/${l.score}`}
            className={`heat-cell ${l.value === 0 ? 'bogey' : ''}`}
            style={l.value > 0 ? { background: `hsl(${Math.round((l.value / best) * 120)} 45% 30%)` } : undefined}
            title={`${l.score}: ${l.route ? l.route.map(label).join(' ') : 'no finish'} · ${Math.round(l.value * 100)}`}
          >
            {l.score}
          </a>
        ))}
      </div>
    </section>
  );
}
