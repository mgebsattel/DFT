import { useEffect, useMemo, useState } from 'react';
import {
  decisionTree, formatRoute, gaussianModel, judgeRoute, parseSegments, throwModelFor,
  type Explanation, type Route, type StrategyOptions, type TreeBranch, type TreeNode,
} from '@dft/core';
import { RouteChips } from '../../components/RouteChips';
import { useSettings } from '../../app/profile';

const pct = (p: number) => (p >= 0.995 ? '100%' : p < 0.005 && p > 0 ? '<1%' : `${Math.round(p * 100)}%`);

/**
 * Decision tree for a route: dart by dart, where your darts are likely to land (your scatter), what that leaves,
 * and what to do with the darts still in hand. Hits on the route follow it; after a miss, your strategy's route.
 */
/** `initial`: open on this route (e.g. your quiz answer); it joins the choices if it isn't among them. */
export function DecisionTree({ score, darts, opts, explanation, initial }: { score: number; darts: number; opts: StrategyOptions; explanation: Explanation | null; initial?: Route | null }) {
  const [settings] = useSettings();
  const model = useMemo(
    () => (settings ? throwModelFor({ throwSigma: settings.throwSigma, ...(settings.throwSpec ? { throwSpec: settings.throwSpec } : {}) }) ?? gaussianModel(settings.throwSigma) : null),
    [settings],
  );
  const choices = useMemo(() => {
    if (!explanation?.recommended) return [];
    const top = [explanation.recommended, ...explanation.alternatives].slice(0, 5).map((r) => r.route);
    return initial && !top.some((r) => formatRoute(r) === formatRoute(initial)) ? [...top.slice(0, 4), initial] : top;
  }, [explanation, initial]);
  const [route, setRoute] = useState<Route | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A new score or number of darts starts from the recommended route again.
  useEffect(() => { setRoute(null); setError(null); }, [score, darts, opts.outRule]);
  const chosen = route ?? initial ?? choices[0] ?? null;
  const key = chosen ? formatRoute(chosen) : '';
  const profileKey = `${JSON.stringify(opts.profile)}|${opts.throwModel?.id ?? ''}|${model?.id ?? ''}`;
  const tree = useMemo(() => (model && chosen ? decisionTree(score, darts, chosen, opts, model) : null), [score, darts, key, profileKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const best = useMemo(() => (model && choices[0] ? decisionTree(score, darts, choices[0], opts, model) : null), [score, darts, profileKey, choices]); // eslint-disable-line react-hooks/exhaustive-deps

  function useTyped() {
    const r = parseSegments(typed);
    const v = r ? judgeRoute(r, score, darts, opts) : null;
    if (!r || !v?.legal) { setError(`"${typed}" doesn't check out ${score} with ${darts} dart${darts === 1 ? '' : 's'}.`); return; }
    setError(null);
    setRoute(r);
  }

  if (!choices.length) return null;
  return (
    <section className="card decision-tree" aria-label="Decision tree">
      <h2>Decision tree</h2>
      <p className="muted small">Pick a route: the tree shows where your darts are likely to land (your scatter), what each leaves, and what to do with the darts still in hand.</p>
      <div className="row tree-routes" role="radiogroup" aria-label="Route">
        {choices.map((r) => {
          const on = formatRoute(r) === key;
          return (
            <button key={formatRoute(r)} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} onClick={() => { setRoute(r); setError(null); }}>
              {formatRoute(r)}
            </button>
          );
        })}
      </div>
      <div className="row tree-own">
        <input aria-label="Your route" placeholder="Your route, e.g. T16 D12" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') useTyped(); }} />
        <button type="button" onClick={useTyped}>Show</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {tree && (
        <>
          <p className="tree-summary">
            <RouteChips route={tree.route} /> checks out <strong>{pct(tree.pFinish)}</strong> of visits for your scatter
            {best && formatRoute(choices[0]!) !== key && <> (recommended {formatRoute(choices[0]!)}: {pct(best.pFinish)})</>}.
            {tree.missesOnFinish !== undefined && darts > 1 && <> When dart 1 misses, you are still on a finish <strong>{pct(tree.missesOnFinish)}</strong> of the time.</>}
          </p>
          <Darts node={tree} depth={0} />
          <p className="muted small">Landings below 2% are left out (still counted in the chances). Open a line for the next dart.</p>
        </>
      )}
    </section>
  );
}

function Darts({ node, depth }: { node: TreeNode; depth: number }) {
  const aim = node.route?.[0];
  return (
    <div className="tree-level">
      <div className="muted small tree-aim">
        Dart {depth + 1} at <strong>{aim}</strong> ({node.remaining}, {node.dartsLeft} in hand)
      </div>
      <ul className="tree-branches">
        {node.branches.map((b) => <Branch key={b.hit} b={b} depth={depth} />)}
        {node.other > 0.005 && <li className="muted small">Elsewhere: {pct(node.other)}</li>}
      </ul>
    </div>
  );
}

function outcome(b: TreeBranch): string {
  const n = b.node;
  return n.state === 'checkout' ? 'checkout' : n.state === 'bust' ? 'bust' : `${n.remaining} left`;
}

function Branch({ b, depth }: { b: TreeBranch; depth: number }) {
  const n = b.node;
  const open = n.state === 'play' && n.branches.length > 0;
  const head = (
    <span className="tree-row">
      <span className={`chip tree-hit ${b.planned ? 'planned' : ''}`}>{b.hit}</span>
      <span className="muted small tree-p">{pct(b.p)}</span>
      <span className="tree-arrow">→</span>
      {n.state === 'checkout' && <strong className="good-text">Checkout!</strong>}
      {n.state === 'bust' && <span className="bad-text">Bust: back to {n.remaining}</span>}
      {n.state === 'leave' && <span>{n.remaining} left for the next visit</span>}
      {n.state === 'play' && (
        <>
          <strong>{n.remaining}</strong>
          {n.route ? (
            <><RouteChips route={n.route} size="sm" /><span className="muted small">{pct(n.pFinish)}</span></>
          ) : n.setup && (
            <span className="small">no finish: set up <RouteChips route={n.setup.aims} size="sm" /> → {n.setup.leave}</span>
          )}
        </>
      )}
    </span>
  );
  return (
    <li role="group" aria-label={`${b.hit}: ${outcome(b)}`} className={b.planned ? 'planned' : ''}>
      {open ? (
        <details>
          <summary>{head}</summary>
          <Darts node={n} depth={depth + 1} />
        </details>
      ) : head}
    </li>
  );
}
