import { useMemo, useState, type ReactNode } from 'react';
import { explain, type LegAdvice, type StrategyOptions } from '@dft/core';
import type { VisitPlan } from '@dft/modes';
import { DecisionTree } from '../features/explore/DecisionTree';
import { AimRow, type OwnAim } from './AimRow';
import { RouteChips } from './RouteChips';
import { RouteExplainer } from './RouteExplainer';
import { SetupAdvicePanel } from './SetupAdvicePanel';

const LABEL = { checkout: 'Checkout', leg: 'Set up', setup: 'Set up' } as const;

/** Where the plan ends: "→ 32 · ~2.1 visits", "→ out", or a bust on purpose. */
function leaves(p: VisitPlan): string | null {
  if (p.kind === 'checkout') return null;
  if (p.kind === 'leg' && p.advice.busts) return `bust on purpose, back to ${p.advice.leave}`;
  const end = p.advice.leave === 0 ? '→ out' : `→ ${p.advice.leave}`;
  return p.kind === 'leg' ? `${end} · ~${p.advice.expectedVisits.toFixed(1)} visits` : end;
}

/**
 * The plan while you throw at the board (phase 38), the same in X01, 121, the duel and both trainers: the route or
 * set-up, "Why?", "If I miss?" (on a finish) and the aim of the next dart. The details open below the box and close with
 * the next dart, so the pad is back in its place.
 */
export function PlanPanel({ plan, score, darts, opts, position, own, message, hide, steady }: {
  /** null: nothing to plan (see `message`); 'pending': still being worked out. */
  plan: VisitPlan | null | 'pending';
  score: number;
  darts: number;
  opts: StrategyOptions;
  /** The number of events: never the same again, also after an undo, so closed details stay closed. */
  position: number;
  /** The aim row; leave it out while no single darts are entered. */
  own?: OwnAim | undefined;
  /** Shown instead of a plan. */
  message?: ReactNode;
  /** The plan can be hidden (checkout trainer). */
  hide?: { hidden: boolean; onToggle(): void };
  /** Keep the height while the plan is worked out or the computer throws, so the pad below doesn't jump. */
  steady?: boolean;
}) {
  const [open, setOpen] = useState<{ at: number; why: boolean; tree: boolean }>({ at: position, why: false, tree: false });
  const now = open.at === position ? open : { at: position, why: false, tree: false };
  const ready = plan && plan !== 'pending' ? plan : null;
  const hidden = !!hide?.hidden;
  const finish = ready?.kind === 'checkout';
  const needed = finish && (now.why || now.tree);
  const explanation = useMemo(() => (needed ? explain(score, darts, opts) : null), [needed, position]); // eslint-disable-line react-hooks/exhaustive-deps
  const end = ready && leaves(ready);
  return (
    <>
      <div className={`plan aim-panel compact ${steady ? 'steady' : ''}`}>
        <div className="aim-panel-row" role="status" aria-label="Hint">
          {plan === 'pending' ? <span className="muted small">…</span>
            : !ready ? <span className="muted small">{message}</span>
            : hidden ? <span className="muted small">Plan hidden</span>
            : (
              <>
                <span className="muted small">{LABEL[ready.kind]}</span>
                <RouteChips route={ready.route} />
                {end && <span className="muted small">{end}</span>}
              </>
            )}
          {ready && hide && <button type="button" className="ghost small" onClick={hide.onToggle}>{hidden ? 'Show' : 'Hide'}</button>}
          {ready && <button type="button" className="ghost small" onClick={() => setOpen({ ...now, why: !now.why })} aria-expanded={now.why}>Why?</button>}
          {finish && <button type="button" className="ghost small" onClick={() => setOpen({ ...now, tree: !now.tree })} aria-expanded={now.tree}>If I miss?</button>}
        </div>
        {own && <AimRow {...own.row} inHint secret={hidden} />}
      </div>
      {now.why && explanation && <RouteExplainer explanation={explanation} />}
      {now.why && ready?.kind === 'setup' && <SetupAdvicePanel advice={ready.advice} />}
      {now.why && ready?.kind === 'leg' && <LegAdvicePanel advice={ready.advice} route={ready.route} />}
      {now.tree && explanation && <DecisionTree score={score} darts={darts} opts={opts} explanation={explanation} />}
    </>
  );
}

/** Why this plan, from the leg engine: fewest visits to the end of the leg for your scatter. */
function LegAdvicePanel({ advice: a, route }: { advice: LegAdvice; route: readonly string[] }) {
  return (
    <section className="explainer" aria-label="Setup advice">
      <div className="explainer-head">
        <div>
          <div className="eyebrow">Fewest visits from {a.start} · {a.dartsLeft} dart{a.dartsLeft === 1 ? '' : 's'}</div>
          <RouteChips route={route} size="lg" />
        </div>
        <div className="leave-box">
          <div className="muted small">{a.leave === 0 ? 'Checks out' : a.busts ? 'Back to' : 'Leaves'}</div>
          {a.leave > 0 && <div className="leave-score">{a.leave}</div>}
        </div>
      </div>
      <div className="reasons"><ul>{a.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>
      <p className="muted small">Worked out for your scatter over the whole leg, with every miss counted and a new plan after each dart.</p>
    </section>
  );
}
