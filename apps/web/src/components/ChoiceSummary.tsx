import type { ChoicePhase, ChoiceSummary } from '@dft/modes';

/** Your X01 aims priced against the best aim for your scatter: totals, by phase, costliest choices. */
export function ChoiceSummaryView({ sum }: { sum: ChoiceSummary }) {
  const phases: [ChoicePhase, string][] = [['scoring', 'Scoring (above 170)'], ['setup', 'Setting up a finish'], ['checkout', 'Checkout']];
  return (
    <>
      <p>
        {sum.differed} of {sum.darts} darts were aimed somewhere else than the best aim for your scatter
        {sum.lost > 0 ? <>, costing about <strong>{sum.lost.toFixed(2)} visits</strong>{sum.legs > 1 ? ` (${(sum.lost / sum.legs).toFixed(2)} per leg)` : ''}</> : ''}.
        {sum.own > 0 && ` You set your own aim for ${sum.own} dart${sum.own === 1 ? '' : 's'}.`}
      </p>
      <p className="muted small">
        {phases.filter(([k]) => sum.byPhase[k].darts).map(([k, name]) => `${name}: ${sum.byPhase[k].differed}/${sum.byPhase[k].darts}, ${sum.byPhase[k].lost.toFixed(2)} visits`).join(' · ')}
      </p>
      {sum.worst.length > 0 && (
        <div className="table-wrap">
          <table className="mini">
            <thead><tr><th>From</th><th>You aimed</th><th>Best</th><th>Visits lost</th></tr></thead>
            <tbody>{sum.worst.map((c, i) => (
              <tr key={i}><td>{c.remaining} ({c.dartsLeft} dart{c.dartsLeft === 1 ? '' : 's'})</td><td>{c.aim}</td><td>{c.best}</td><td>+{c.lost.toFixed(2)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className="muted small">Visits lost: how many more visits the leg takes on average with your aim than with the best one, for a player of your scatter. Small numbers add up over many legs.</p>
    </>
  );
}
