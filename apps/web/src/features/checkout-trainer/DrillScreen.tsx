import { useEffect, useMemo, useState } from 'react';
import { applyDart, bestRoute, canFinish, explain, judgeRoute, label, parseSegment, parseSegments, type OutRule } from '@dft/core';
import {
  BEST_AIM, checkoutDrill, simulatedDart, visitsPerFinish, replay, strategyOptions,
  type AimDecision, type CheckoutDrillConfig, type CheckoutDrillState, type DrillEvent, type RoundRecord,
} from '@dft/modes';
import type { SessionRecord } from '@dft/storage';
import { DartPad } from '../../components/DartPad';
import { NextPractice } from '../../components/Practice';
import { AimRow, useOwnAim } from '../../components/AimRow';
import { DartInput } from '../../components/DartInput';
import { RouteChips } from '../../components/RouteChips';
import { RouteExplainer } from '../../components/RouteExplainer';
import { SessionThrows } from '../../components/ThrowReport';
import { useRepos } from '../../app/repos';
import { KeepAwake } from '../../app/KeepAwake';
import { navigate } from '../../app/router';
import { describeConfig } from './describe';
import { DecisionTree } from '../explore/DecisionTree';
import { PlayArea } from '../../components/PlayArea';

type DrillSession = SessionRecord<CheckoutDrillConfig, DrillEvent>;

export function DrillScreen({ id }: { id: string }) {
  const { sessions, settings } = useRepos();
  const [session, setSession] = useState<DrillSession | null | undefined>(undefined);
  const [showPlan, setShowPlan] = useState(true);
  /** Index of the finished round whose feedback is on screen. */
  const [feedbackFor, setFeedbackFor] = useState<number | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [why, setWhy] = useState(false);

  useEffect(() => {
    void sessions.get(id).then((s) => setSession((s as DrillSession | undefined) ?? null));
    void settings.load().then((s) => setShowPlan(s.showPlan));
  }, [id, sessions, settings]);

  const state = useMemo(() => (session ? replay(checkoutDrill, session.config, session.events) : null), [session]);

  if (session === undefined) return <div className="page"><p className="muted">Loading…</p></div>;
  if (session === null || !state) {
    return (
      <div className="page">
        <p>This session doesn't exist anymore.</p>
        <button onClick={() => navigate('train')}>New session</button>
      </div>
    );
  }

  function dispatch(event: DrillEvent) {
    const s = session!;
    const events = [...s.events, event];
    const next = replay(checkoutDrill, s.config, events);
    const updated: DrillSession = { ...s, events, updatedAt: Date.now(), finished: checkoutDrill.isFinished(next), summary: checkoutDrill.summary(next) };
    setSession(updated);
    sessions.save(updated).catch(() => {}); // SaveNotice says so and can try again
    setWhy(false);
    if (next.history.length > state!.history.length) setFeedbackFor(next.history.length - 1);
    else setFeedbackFor(null);
  }

  const cfg = session.config;
  const round = feedbackFor !== null ? state.history[feedbackFor] : undefined;
  const summary = checkoutDrill.summary(state);
  const progress = `${Math.min(state.history.length + (state.current ? 1 : 0), cfg.rounds ?? Infinity)}${cfg.rounds ? ` / ${cfg.rounds}` : ''}`;

  return (
    <div className="page drill">
      <div className="drill-bar">
        <span className="muted small">{describeConfig(cfg)}</span>
        <span className="score-pill">Round {progress} · {cfg.style === 'sim' ? `best aims ${(summary.aims?.best ?? 0) + (state.current?.decisions ?? []).filter((d) => d.credit >= BEST_AIM).length}/${(summary.aims?.decisions ?? 0) + (state.current?.decisions?.length ?? 0)}` : `✓ ${summary.successes}`}</span>
      </div>

      {round ? (
        <><KeepAwake /><Feedback round={round} config={cfg} onNext={() => setFeedbackFor(null)} onUndo={() => dispatch({ type: 'undo' })} /></>
      ) : state.current ? (
        cfg.style === 'quiz' ? (
          <QuizRound cfg={cfg} state={state} draft={draft} setDraft={setDraft} dispatch={dispatch} why={why} setWhy={setWhy} />
        ) : cfg.style === 'sim' ? (
          <SimRound cfg={cfg} state={state} dispatch={dispatch} />
        ) : (
          <BoardRound cfg={cfg} state={state} showPlan={showPlan} setShowPlan={setShowPlan} dispatch={dispatch} why={why} setWhy={setWhy} />
        )
      ) : (
        <><Summary state={state} session={session} />{session && state.config.style === 'board' && <SessionThrows session={session} />}</>
      )}
    </div>
  );
}

/** What the darts picked so far leave: "40 left · 2 darts", "Checked out", "Bust". */
function draftLeft(score: number, draft: readonly string[], darts: number, outRule: OutRule): string {
  let left = score;
  for (let i = 0; i < draft.length; i++) {
    const seg = parseSegment(draft[i]!);
    if (!seg) return '';
    const r = applyDart(left, seg, outRule);
    if (r.kind === 'bust') return `Bust after dart ${i + 1}`;
    if (r.kind === 'finished') return i === draft.length - 1 ? 'Checked out' : `Checked out after dart ${i + 1}: remove the rest`;
    left = r.remaining;
  }
  const inHand = darts - draft.length;
  return `${left} left · ${inHand} dart${inHand === 1 ? '' : 's'} in hand`;
}

function QuizRound(p: { cfg: CheckoutDrillConfig; state: CheckoutDrillState; draft: string[]; setDraft(d: string[]): void; dispatch(e: DrillEvent): void; why: boolean; setWhy(v: boolean): void }) {
    const cur = p.state.current!;
    const full = p.draft.length >= p.cfg.dartsPerVisit;
    const submit = () => {
      p.dispatch({ type: 'answer', route: p.draft });
      p.setDraft([]);
    };
    return (
      <PlayArea input={<DartPad disabled={full} onDart={(l) => p.setDraft([...p.draft, l])} />}>
        <div className="target">
          <div className="target-score" aria-label="Finish">{cur.score}</div>
          <div className="muted">{p.cfg.dartsPerVisit} dart{p.cfg.dartsPerVisit === 1 ? '' : 's'} in hand · which route do you take?</div>
        </div>
        <div className="draft">
          <RouteChips route={p.draft} size="lg" placeholder="Tap your darts" />
        </div>
        {p.draft.length > 0 && <p className="draft-left" role="status" aria-label="Remaining">{draftLeft(cur.score, p.draft, p.cfg.dartsPerVisit, p.cfg.outRule)}</p>}
        <div className="row actions">
          <button className="primary" disabled={p.draft.length === 0} onClick={submit}>Check</button>
          <button disabled={p.draft.length === 0} onClick={() => p.setDraft(p.draft.slice(0, -1))}>Remove last</button>
          <button className="ghost" onClick={() => { p.setDraft([]); p.dispatch({ type: 'skip' }); }}>Show me</button>
        </div>
      </PlayArea>
    );
  }

function BoardRound(p: { cfg: CheckoutDrillConfig; state: CheckoutDrillState; showPlan: boolean; setShowPlan(v: boolean): void; dispatch(e: DrillEvent): void; why: boolean; setWhy(v: boolean): void }) {
    const cur = p.state.current!;
    const plan = checkoutDrill.plan(p.state);
    const own = useOwnAim(plan?.[0]);
    const [tree, setTree] = useState(false);
    const explanation = p.why || tree ? checkoutDrill.explainCurrent(p.state) : null;
    return (
      <PlayArea input={(
        <DartInput
          aim={own.picking}
          {...(own.aim ? { target: own.aim } : {})}
          onDart={(hit, at) => { const dart = own.take(hit, at); if (dart) p.dispatch({ type: 'dart', ...dart }); }}
          onUndo={cur.thrown.length ? () => { own.reset(); p.dispatch({ type: 'undo' }); } : undefined}
        />
      )}>
        <div className="target">
          {cur.remaining !== cur.score && <div className="muted small">from {cur.score}</div>}
          {visitsPerFinish(p.cfg) > 1 && <div className="muted small" aria-label="Visit">Visit {cur.visit ?? 1} of {visitsPerFinish(p.cfg)}</div>}
          <div className="target-score" aria-label="Remaining">{cur.remaining}</div>
          <div className="darts-left" aria-label={`${cur.dartsLeft} darts left`}>
            {Array.from({ length: p.cfg.dartsPerVisit }, (_, i) => (
              <span key={i} className={`dot ${i < p.cfg.dartsPerVisit - cur.dartsLeft ? 'used' : ''}`} />
            ))}
          </div>
          {cur.thrown.length > 0 && <div className="thrown"><RouteChips route={cur.thrown.slice(-(p.cfg.dartsPerVisit - cur.dartsLeft) || cur.thrown.length)} size="sm" /></div>}
        </div>
        <div className="plan aim-panel compact">
          <div className="aim-panel-row">
          {p.showPlan ? (
            <>
              <span className="muted small">{cur.thrown.length ? 'New plan' : 'Plan'}</span>
              <RouteChips route={plan} placeholder="No finish this visit: leave a good score" />
            </>
          ) : (
            <span className="muted small">Plan hidden</span>
          )}
          <button className="ghost small" onClick={() => p.setShowPlan(!p.showPlan)}>{p.showPlan ? 'Hide' : 'Show'}</button>
          <button className="ghost small" onClick={() => p.setWhy(!p.why)} aria-expanded={p.why}>Why?</button>
          <button className="ghost small" onClick={() => setTree(!tree)} aria-expanded={tree}>If I miss?</button>
          </div>
          <AimRow {...own.row} inHint secret={!p.showPlan} />
        </div>
        {p.why && explanation && <RouteExplainer explanation={explanation} />}
        {tree && explanation && (
          <DecisionTree score={cur.remaining} darts={cur.dartsLeft} opts={strategyOptions(p.cfg)} explanation={explanation} />
        )}
      </PlayArea>
    );
}

const pct = (p: number) => `${Math.round(p * 100)}%`;
/** Two percentages that differ: one decimal when whole percents would read the same. */
const pcts = (a: number, b: number): [string, string] => {
  if (pct(a) !== pct(b)) return [pct(a), pct(b)];
  const one = (p: number) => `${(p * 100).toFixed(1)}%`;
  return [one(a), one(b)];
};

/** How an aim compares with the best one: "best aim" or "Better: D10 (42% vs 30%)". */
function aimVerdict(d: AimDecision): string {
  if (d.credit >= BEST_AIM) return 'best aim';
  if (d.next !== undefined && d.bestNext !== undefined) {
    // No finish this visit: compare the finish each aim leaves.
    const why = d.bestLeave == null ? '' : d.bestLeave === d.leave ? `, same ${d.bestLeave} leave, safer misses` : `, leaves ${d.bestLeave}`;
    const [a, b] = pcts(d.bestNext, d.next);
    return `Better: ${d.best}${why} (${a} vs ${b} to finish next visit)`;
  }
  if (d.p !== undefined && d.bestP !== undefined) {
    const [a, b] = pcts(d.bestP, d.p);
    return a === b ? `Better: ${d.best} (same ${a} to finish, a better leave after a miss)` : `Better: ${d.best} (${a} vs ${b} to finish)`;
  }
  if (d.visits !== undefined && d.bestVisits !== undefined) return `Better: ${d.best} (${d.bestVisits.toFixed(2)} vs ${d.visits.toFixed(2)} visits)`;
  return `Better: ${d.best}`;
}

/** Simulated round (phase 20): you choose the aim, your scatter throws it, then you re-plan from where it landed. */
function SimRound(p: { cfg: CheckoutDrillConfig; state: CheckoutDrillState; dispatch(e: DrillEvent): void }) {
  const cur = p.state.current!;
  const [hint, setHint] = useState(false);
  const inVisit = p.cfg.dartsPerVisit - cur.dartsLeft;
  const last = cur.decisions?.length ? cur.decisions[cur.decisions.length - 1]! : null;
  const best = hint ? checkoutDrill.plan(p.state) : null;
  const aim = (target: string) => {
    if (target === 'Miss') return;
    setHint(false);
    p.dispatch({ type: 'dart', hit: simulatedDart(p.state, target), aim: target });
  };
  return (
    <PlayArea input={<DartInput aim onDart={(target) => aim(target)} onUndo={cur.thrown.length ? () => p.dispatch({ type: 'undo' }) : undefined} />}>
      <div className="target">
        {cur.remaining !== cur.score && <div className="muted small">from {cur.score}</div>}
        {visitsPerFinish(p.cfg) > 1 && <div className="muted small" aria-label="Visit">Visit {cur.visit ?? 1} of {visitsPerFinish(p.cfg)}</div>}
        <div className="target-score" aria-label="Remaining">{cur.remaining}</div>
        <div className="darts-left" aria-label={`${cur.dartsLeft} darts left`}>
          {Array.from({ length: p.cfg.dartsPerVisit }, (_, i) => <span key={i} className={`dot ${i < inVisit ? 'used' : ''}`} />)}
        </div>
        {inVisit > 0 && <div className="thrown"><RouteChips route={cur.thrown.slice(-inVisit)} size="sm" /></div>}
      </div>
      {last && (
        <p className={`sim-last ${last.credit >= BEST_AIM ? 'good' : 'off'}`} role="status" aria-label="Last dart">
          Aimed {last.aim} → <strong>{last.hit}</strong>{last.hit === last.aim ? '' : ' (missed)'} · {aimVerdict(last)}
        </p>
      )}
      <div className="plan">
        <span className="muted small">Where do you aim?{inVisit > 0 && last && last.hit !== last.aim ? ' Re-plan from here.' : ''}</span>
        {hint ? <RouteChips route={best} size="sm" placeholder="no finish this visit" /> : <button className="ghost small" onClick={() => setHint(true)}>Hint</button>}
      </div>
    </PlayArea>
  );
}

/** Sim feedback: every aim of the round, where it landed, and how it compares with the best. */
function AimList({ decisions, count = true }: { decisions: readonly AimDecision[]; count?: boolean }) {
  const best = decisions.filter((d) => d.credit >= BEST_AIM).length;
  return (
    <section className="aim-list" aria-label="Your aims">
      <div className="muted small">{count ? `Your aims: ${best} of ${decisions.length} the best` : 'Your aims'}</div>
      <ol>
        {decisions.map((d, i) => (
          <li key={i} className={d.credit >= BEST_AIM ? 'good' : 'off'}>
            <span>{d.aim} → <strong>{d.hit}</strong></span>
            {d.afterMiss && <span className="tag">after a miss</span>}
            <span className="muted small">{aimVerdict(d)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Feedback({ round, config, onNext, onUndo }: { round: RoundRecord; config: CheckoutDrillConfig; onNext(): void; onUndo(): void }) {
  const [why, setWhy] = useState(false);
  const [tree, setTree] = useState(false);
  const opts = strategyOptions(config);
  // Above 170 (6- and 9-dart finishes) there is no one-visit route to explain.
  const e = useMemo(() => (canFinish(round.score, config.dartsPerVisit, config.outRule) ? explain(round.score, config.dartsPerVisit, opts) : null), [round.score, config.dartsPerVisit, opts.outRule, opts.profile]); // eslint-disable-line react-hooks/exhaustive-deps
  const multi = visitsPerFinish(config) > 1;
  const visitsText = multi && round.visits ? ` (${round.visits} visit${round.visits === 1 ? '' : 's'})` : '';
  const verdict = useMemo(() => {
    if (round.outcome !== 'legal' || !round.answer) return null;
    const r = parseSegments(round.answer.join(' '));
    return r ? judgeRoute(r, round.score, config.dartsPerVisit, opts) : null;
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps

  const sim = config.style === 'sim' && !!round.decisions?.length;
  const aimsBest = round.decisions?.filter((d) => d.credit >= BEST_AIM).length ?? 0;
  const aimsAll = round.decisions?.length ?? 0;
  // Sim: the choice of aim is the skill, the dice decide whether it checks out.
  const good = sim ? aimsBest === aimsAll : round.outcome === 'correct' || round.outcome === 'checked-out';
  /** A working route nearly as good as the best: not a miss. */
  const close = sim ? aimsBest > 0 : round.outcome === 'legal' && (round.credit ?? 0) >= 0.8;
  let title: string;
  switch (round.outcome) {
    case 'correct': title = 'Spot on: that\'s the recommended route'; break;
    case 'legal': title = `That works: #${round.rank} of ${e?.routeCount ?? '?'} routes, ${Math.round((round.credit ?? 0) * 100)}% as good`; break;
    case 'illegal': title = `That doesn't check out ${round.score}`; break;
    case 'checked-out': title = `Checked out in ${round.thrown.length} dart${round.thrown.length === 1 ? '' : 's'}${visitsText}`; break;
    case 'bust': title = multi ? `Bust in the last visit` : 'Bust'; break;
    case 'not-finished': title = multi ? `${round.leave} left after ${round.thrown.length} darts` : `${round.leave} left`; break;
    case 'skipped': title = `Here's the route for ${round.score}`; break;
  }
  const result = title;
  if (sim) title = aimsBest === aimsAll ? `Best aim with every dart${aimsAll > 1 ? ` (${aimsAll})` : ''}` : `${aimsBest} of ${aimsAll} aims the best`;
  const reasons = verdict?.reasons.length ? verdict.reasons : round.outcome === 'correct' && e ? e.reasons : [];
  return (
    <section className={`feedback ${good ? 'good' : close ? 'close' : round.outcome === 'skipped' ? 'neutral' : 'bad'}`} aria-live="polite">
      <div className="eyebrow">Finish {round.score}</div>
      <h2>{title}</h2>
      {sim && <p className="muted small" aria-label="Result">Your scatter: {result.charAt(0).toLowerCase() + result.slice(1)}</p>}
      {(round.answer || round.thrown.length > 0) && (
        <div className="feedback-row"><span className="muted small">{round.answer ? 'You said' : 'You threw'}</span><RouteChips route={round.answer ?? round.thrown} /></div>
      )}
      {round.decisions && round.decisions.length > 0 && <AimList decisions={round.decisions} count={!sim} />}
      {(!multi || round.recommended) && (
        <div className="feedback-row"><span className="muted small">{multi ? 'One-visit route' : 'Recommended'}</span><RouteChips route={round.recommended} /></div>
      )}
      {!multi && round.outcome === 'not-finished' && round.leave !== null && (
        <div className="feedback-row">
          <span className="muted small">Next visit</span>
          <RouteChips route={bestRoute(round.leave, 3, opts)?.map(label) ?? null} placeholder="no finish, score to set one up" />
        </div>
      )}
      {reasons.length > 0 && (
        <ul className="reasons-list">{reasons.map((r) => <li key={r.evaluatorId}>{r.text}</li>)}</ul>
      )}
      <div className="row actions">
        <button className="primary" onClick={onNext} autoFocus>Next</button>
        {e && <button onClick={() => setWhy(!why)} aria-expanded={why}>Why?</button>}
        {e && <button onClick={() => setTree(!tree)} aria-expanded={tree}>If I miss?</button>}
        <button className="ghost" onClick={onUndo}>Undo</button>
      </div>
      {why && e && <RouteExplainer explanation={e} />}
      {tree && e && <DecisionTree score={round.score} darts={config.dartsPerVisit} opts={opts} explanation={e} initial={verdict?.legal ? verdict.scored!.route : null} />}
    </section>
  );
}

function Summary({ state, session }: { state: CheckoutDrillState; session: DrillSession }) {
  const s = checkoutDrill.summary(state);
  const sim = state.config.style === 'sim';
  const missed = sim
    ? state.history.filter((r) => r.decisions?.some((d) => d.credit < BEST_AIM))
    : state.history.filter((r) => r.outcome !== 'correct' && r.outcome !== 'checked-out');
  return (
    <section className="summary">
      <h2>Session done</h2>
      {sim && s.aims ? (
      <div className="stats">
        <div><strong>{s.aims.best}/{s.aims.decisions}</strong><span>best aims</span></div>
        <div><strong>{s.aims.decisions ? `${Math.round(s.aims.credit * 100)}%` : '–'}</strong><span>aim quality (close aims count partly)</span></div>
        {s.aims.afterMiss > 0 && <div><strong>{s.aims.afterMissBest}/{s.aims.afterMiss}</strong><span>best re-routes after a miss</span></div>}
        <div><strong>{s.successes}/{s.rounds}</strong><span>checked out (your scatter decides)</span></div>
      </div>
      ) : (
      <div className="stats">
        <div><strong>{s.successes}/{s.rounds}</strong><span>{state.config.style === 'quiz' ? 'best route' : 'checked out'}</span></div>
        <div><strong>{s.successRate === null ? '–' : `${Math.round(s.successRate * 100)}%`}</strong><span>{state.config.style === 'quiz' ? 'score (close routes count partly)' : 'success'}</span></div>
        {s.averageDarts !== null && <div><strong>{s.averageDarts.toFixed(1)}</strong><span>darts per checkout</span></div>}
      </div>
      )}
      {missed.length > 0 && (
        <>
          <h3>Worth another look</h3>
          <ul className="review">
            {missed.map((r, i) => (
              <li key={i}>
                <a href={`#/explore/${r.score}`}>{r.score}</a>
                <RouteChips route={r.recommended} size="sm" />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="row actions">
        <button className="primary" onClick={() => navigate('train')}>Train again</button>
        <NextPractice session={session} />
        <button onClick={() => navigate('history')}>History</button>
      </div>
    </section>
  );
}
