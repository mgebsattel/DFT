import { PROBABILITY_TIE, describeBranch, formatRoute, label, type Explanation } from '@dft/core';
import { RouteChips } from './RouteChips';

const SHORT: Record<string, string> = {
  'fewest-darts': 'Darts',
  'double-quality': 'Double',
  'miss-tolerance': 'Misses',
  'target-size': 'Size',
  'board-flow': 'Flow',
  preference: 'Fav',
};
const labels = (r: Explanation['alternatives'][number]['route']) => r.map(label);

/** The "Why?" panel: recommendation, reasons, route comparison and what happens after a miss. */
export function RouteExplainer({ explanation: e, alternatives = 4 }: { explanation: Explanation; alternatives?: number }) {
  if (!e.recommended) {
    return (
      <section className="explainer">
        <p className="muted">No checkout from {e.remaining} with {e.dartsLeft} dart{e.dartsLeft === 1 ? '' : 's'}.</p>
      </section>
    );
  }
  const rows = [e.recommended, ...e.alternatives.slice(0, alternatives)];
  const weights = e.recommended.breakdown.filter((b) => b.weight > 0);
  const tree = groupBy(e.missTree, (b) => b.dartIndex);
  return (
    <section className="explainer" aria-label="Route explanation">
      <div className="explainer-head">
        <div>
          <div className="eyebrow">Best from {e.remaining} · {e.dartsLeft} dart{e.dartsLeft === 1 ? '' : 's'}</div>
          <div aria-label="Recommended route"><RouteChips route={labels(e.recommended.route)} size="lg" /></div>
        </div>
        <div className="muted small">{e.routeCount} legal routes</div>
      </div>

      {e.probability && (
        <div className="reasons probability">
          <h3>At your level</h3>
          <p>{e.probability.summary}</p>
          {e.standardRoute && (
            <p className="muted small">
              The standard strategy plays {formatRoute(e.standardRoute)}: within {Math.round(PROBABILITY_TIE * 100)}% the standard order decides,
              beyond that the maths for your scatter does.
            </p>
          )}
        </div>
      )}

      {e.reasons.length > 0 && e.alternatives[0] && (
        <div className="reasons">
          <h3>Why {formatRoute(e.recommended.route)} over {formatRoute(e.alternatives[0].route)}</h3>
          <ul>{e.reasons.map((r) => <li key={r.evaluatorId}>{r.text}</li>)}</ul>
        </div>
      )}

      <h3>Compared</h3>
      <div className="table-wrap">
        <table className="compare">
          <thead>
            <tr>
              <th>Route</th>
              {weights.map((b) => <th key={b.id} title={`${b.label} (weight ${b.weight})`}>{SHORT[b.id] ?? b.label}</th>)}
              <th>Total</th>
              {e.probability && <th title="Chance to check out this visit at your level">P</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={formatRoute(r.route)} className={i === 0 ? 'best' : ''}>
                <td><RouteChips route={labels(r.route)} size="sm" /></td>
                {r.breakdown.filter((b) => b.weight > 0).map((b) => (
                  <td key={b.id} title={b.result.detail}>
                    <span className="meter"><span style={{ width: `${Math.round(b.score * 100)}%` }} /></span>
                  </td>
                ))}
                <td className="num">{r.total.toFixed(1)}</td>
                {e.probability && <td className="num">{r.p === undefined ? '–' : `${(r.p * 100).toFixed(r.p < 0.1 ? 1 : 0)}%`}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Bars show each criterion from 0 to 100%; the total weighs them ({weights.map((b) => `${b.label.toLowerCase()} ×${b.weight}`).join(', ')}).</p>

      <details className="misstree">
        <summary>If a dart misses</summary>
        {[...tree.entries()].map(([i, branches]) => (
          <div key={i} className="misstree-dart">
            <div className="misstree-aim">Dart {i + 1}: aim <strong>{label(branches[0]!.aim)}</strong> on {branches[0]!.remainingBefore}</div>
            <ul>
              {branches.map((b, k) => (
                <li key={k} className={`branch ${b.result}`}>
                  <span>{describeBranch(b).replace(`${label(b.aim)} `, '')}</span>
                  {b.replan && (
                    <span className="replan">
                      {b.replanIsNextVisit ? 'next visit ' : '→ '}
                      <RouteChips route={b.replan.map(label)} size="sm" />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </details>
    </section>
  );
}

function groupBy<T, K>(items: readonly T[], key: (t: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const it of items) {
    const k = key(it);
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return m;
}
