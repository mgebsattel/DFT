import { useEffect, useMemo, useState } from 'react';
import { adviseSetup, describeLeave, judgeSetup, label, parseSegments } from '@dft/core';
import {
  DEFAULT_SETUP_CONFIG, replay, setupDrill, setupPool, setupStrategy,
  type SetupDrillConfig, type SetupDrillState, type SetupEvent, type SetupRound,
} from '@dft/modes';
import { newSessionId, type SessionRecord } from '@dft/storage';
import { DartPad } from '../../components/DartPad';
import { AimRow, useOwnAim } from '../../components/AimRow';
import { DartInput } from '../../components/DartInput';
import { RouteChips } from '../../components/RouteChips';
import { SetupAdvicePanel } from '../../components/SetupAdvicePanel';
import { SessionThrows } from '../../components/ThrowReport';
import { Stepper } from '../../components/Stepper';
import { useRepos } from '../../app/repos';
import { KeepAwake } from '../../app/KeepAwake';
import { navigate } from '../../app/router';
import { strategyConfig } from '../../app/profile';
import { RoundsField, Segmented } from '../checkout-trainer/TrainerSetup';
import { PlayArea } from '../../components/PlayArea';

type SetupSession = SessionRecord<SetupDrillConfig, SetupEvent>;

const PRESETS: [string, number, number][] = [['171–220', 171, 220], ['171–300', 171, 300], ['221–360', 221, 360], ['301–501', 301, 501]];

export function describeSetupConfig(c: SetupDrillConfig): string {
  return `Setup · ${c.min}–${c.max}${c.includeBogeys ? ' + bogeys' : ''} · ${c.style === 'quiz' ? 'Quiz' : 'Board'}`;
}

/** Setup trainer settings. */
export function SetupTrainerSetup() {
  const repos = useRepos();
  const [cfg, setCfg] = useState<SetupDrillConfig>(DEFAULT_SETUP_CONFIG);
  const set = (p: Partial<SetupDrillConfig>) => setCfg((c) => ({ ...c, ...p }));
  const error = cfg.rounds !== null && (!Number.isInteger(cfg.rounds) || cfg.rounds < 1 || cfg.rounds > 500) ? 'Rounds: 1 to 500.' : cfg.min > cfg.max ? 'The lowest score is above the highest.' : setupPool(cfg).length === 0 ? 'No set-up scores in this range.' : null;

  async function start() {
    const s = await repos.settings.load();
    const full: SetupDrillConfig = {
      ...cfg, outRule: s.outRule, seed: Math.floor(Math.random() * 2 ** 31), ...strategyConfig(s),
    };
    const state = setupDrill.init(full);
    const now = Date.now();
    const id = newSessionId();
    await repos.sessions.save({ id, modeId: setupDrill.id, config: full, events: [], createdAt: now, updatedAt: now, finished: false, summary: setupDrill.summary(state) });
    navigate(`setup/${id}`);
  }

  return (
    <div className="page setup">
      <h1>Setup trainer</h1>
      <p className="muted">You can't check out this visit. Score so the next visit starts on a good finish.</p>
      <fieldset>
        <legend>Start scores</legend>
        <div className="presets">
          {PRESETS.map(([l, lo, hi]) => (
            <button key={l} type="button" className={cfg.min === lo && cfg.max === hi ? 'on' : ''} onClick={() => set({ min: lo, max: hi })}>{l}</button>
          ))}
        </div>
        <div className="row">
          <div className="field"><span>From</span>
            <Stepper label="Lowest start score" min={2} max={501} value={cfg.min} onChange={(v) => set({ min: v ?? NaN })} invalid={!!error} />
          </div>
          <div className="field"><span>To</span>
            <Stepper label="Highest start score" min={2} max={501} value={cfg.max} onChange={(v) => set({ max: v ?? NaN })} invalid={!!error} />
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={cfg.includeBogeys} onChange={(e) => set({ includeBogeys: e.target.checked })} />
          Also bogey numbers (159, 162, 163, 165, 166, 168, 169)
        </label>
      </fieldset>
      <fieldset>
        <legend>How you train</legend>
        <Segmented
          value={cfg.style}
          options={[['quiz', 'Quiz: plan the visit'], ['board', 'At the board: enter your darts']]}
          onChange={(v) => set({ style: v as SetupDrillConfig['style'] })}
        />
      </fieldset>
      <fieldset>
        <legend>Session</legend>
        <RoundsField value={cfg.rounds} onChange={(rounds) => set({ rounds })} />
      </fieldset>
      <p className="muted small strategy-note">Leaves are rated with your strategy. <a href="#/strategy">Change</a></p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={!!error} onClick={() => void start()}>Start</button>
    </div>
  );
}

/** A running (or finished) setup session. */
export function SetupScreen({ id }: { id: string }) {
  const { sessions } = useRepos();
  const [session, setSession] = useState<SetupSession | null | undefined>(undefined);
  const [feedbackFor, setFeedbackFor] = useState<number | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [why, setWhy] = useState(false);

  useEffect(() => { void sessions.get(id).then((s) => setSession((s as SetupSession | undefined) ?? null)); }, [id, sessions]);
  const state = useMemo(() => (session ? replay(setupDrill, session.config, session.events) : null), [session]);

  if (session === undefined) return <div className="page"><p className="muted">Loading…</p></div>;
  if (!session || !state) return <div className="page"><p>This session doesn't exist anymore.</p><button onClick={() => navigate('setup-train')}>New session</button></div>;

  function dispatch(event: SetupEvent) {
    const s = session!;
    const events = [...s.events, event];
    const next = replay(setupDrill, s.config, events);
    const updated: SetupSession = { ...s, events, updatedAt: Date.now(), finished: setupDrill.isFinished(next), summary: setupDrill.summary(next) };
    setSession(updated);
    sessions.save(updated).catch(() => {}); // SaveNotice says so and can try again
    setWhy(false);
    setFeedbackFor(next.history.length > state!.history.length ? next.history.length - 1 : null);
  }

  const cfg = session.config;
  const summary = setupDrill.summary(state);
  const round = feedbackFor !== null ? state.history[feedbackFor] : undefined;
  const progress = `${Math.min(state.history.length + (state.current ? 1 : 0), cfg.rounds ?? Infinity)}${cfg.rounds ? ` / ${cfg.rounds}` : ''}`;

  return (
    <div className="page drill">
      <div className="drill-bar">
        <span className="muted small">{describeSetupConfig(cfg)}</span>
        <span className="score-pill">Round {progress} · ✓ {summary.successes}</span>
      </div>
      {round ? (
        <><KeepAwake /><SetupFeedback round={round} config={cfg} onNext={() => setFeedbackFor(null)} onUndo={() => dispatch({ type: 'undo' })} /></>
      ) : state.current ? (
        cfg.style === 'quiz' ? (
          <PlayArea input={<DartPad disabled={draft.length >= 3} onDart={(l) => setDraft([...draft, l])} />}>
            <div className="target">
              <div className="target-score" aria-label="Start score">{state.current.start}</div>
              <div className="muted">No finish this visit · what do you aim for?</div>
            </div>
            <div className="draft"><RouteChips route={draft} size="lg" placeholder="Tap your three aims" /></div>
            <div className="row actions">
              <button className="primary" disabled={draft.length === 0} onClick={() => { dispatch({ type: 'answer', aims: draft }); setDraft([]); }}>Check</button>
              <button disabled={draft.length === 0} onClick={() => setDraft(draft.slice(0, -1))}>Remove last</button>
              <button className="ghost" onClick={() => { setDraft([]); dispatch({ type: 'skip' }); }}>Show me</button>
            </div>
          </PlayArea>
        ) : (
          <BoardSetup state={state} why={why} setWhy={setWhy} dispatch={dispatch} />
        )
      ) : (
        <><SetupSummary state={state} />{session && state.config.style === 'board' && <SessionThrows session={session} />}</>
      )}
    </div>
  );
}

function BoardSetup({ state, why, setWhy, dispatch }: { state: SetupDrillState; why: boolean; setWhy(v: boolean): void; dispatch(e: SetupEvent): void }) {
  const cur = state.current!;
  const advice = setupDrill.adviceNow(state)!;
  const own = useOwnAim(advice.aims[0] && label(advice.aims[0]));
  return (
    <PlayArea input={(
      <DartInput
        aim={own.picking}
        {...(own.aim ? { target: own.aim } : {})}
        onDart={(hit, at) => { const dart = own.take(hit, at); if (dart) dispatch({ type: 'dart', ...dart }); }}
        onUndo={cur.thrown.length ? () => { own.reset(); dispatch({ type: 'undo' }); } : undefined}
      />
    )}>
      <div className="target">
        {cur.remaining !== cur.start && <div className="muted small">from {cur.start}</div>}
        <div className="target-score" aria-label="Remaining">{cur.remaining}</div>
        <div className="darts-left" aria-label={`${cur.dartsLeft} darts left`}>
          {[0, 1, 2].map((i) => <span key={i} className={`dot ${i < 3 - cur.dartsLeft ? 'used' : ''}`} />)}
        </div>
        {cur.thrown.length > 0 && <div className="thrown"><RouteChips route={cur.thrown} size="sm" /></div>}
      </div>
      <div className="plan aim-panel compact">
        <div className="aim-panel-row">
        <span className="muted small">{cur.thrown.length ? 'New plan' : 'Plan'}</span>
        <RouteChips route={advice.aims.map(label)} />
        <span className="muted small">{advice.leave === 0 ? '→ out' : `→ ${advice.leave}`}</span>
        <button className="ghost small" onClick={() => setWhy(!why)} aria-expanded={why}>Why?</button>
        </div>
        <AimRow {...own.row} inHint />
      </div>
      {why && <SetupAdvicePanel advice={advice} />}
    </PlayArea>
  );
}

function SetupFeedback({ round, config, onNext, onUndo }: { round: SetupRound; config: SetupDrillConfig; onNext(): void; onUndo(): void }) {
  const [why, setWhy] = useState(false);
  const o = setupStrategy(config);
  const advice = useMemo(() => adviseSetup(round.start, 3, o), [round.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const verdict = useMemo(() => {
    const r = round.answer ? parseSegments(round.answer.join(' ')) : null;
    return r ? judgeSetup(r, round.start, 3, o) : null;
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps
  const leaveText = round.leave === null ? '' : describeLeave(round.leave, o);
  let title: string;
  switch (round.outcome) {
    case 'correct': title = 'Spot on: that sets up the best finish'; break;
    case 'ok': title = `That leaves ${round.leave}: ${leaveText}. There's better.`; break;
    case 'poor': title = round.leave === null ? `That plan busts from ${round.start}` : `That leaves ${round.leave}: ${leaveText}`; break;
    case 'set-up': title = `${round.leave} left: ${leaveText}`; break;
    case 'checked-out': title = 'Checked out!'; break;
    case 'no-setup': title = `${round.leave} left: ${leaveText}`; break;
    case 'bust': title = 'Bust'; break;
    case 'skipped': title = `Here's how to set up from ${round.start}`; break;
  }
  const good = ['correct', 'set-up', 'checked-out'].includes(round.outcome);
  return (
    <section className={`feedback ${good ? 'good' : round.outcome === 'skipped' ? 'neutral' : 'bad'}`} aria-live="polite">
      <div className="eyebrow">Set up from {round.start}</div>
      <h2>{title}</h2>
      {(round.answer || round.thrown.length > 0) && (
        <div className="feedback-row"><span className="muted small">{round.answer ? 'You said' : 'You threw'}</span><RouteChips route={round.answer ?? round.thrown} /></div>
      )}
      <div className="feedback-row">
        <span className="muted small">Recommended</span><RouteChips route={round.recommended} />
        <span className="muted small">{round.recommendedLeave === 0 ? '→ out' : `→ ${round.recommendedLeave}`}</span>
      </div>
      {verdict && verdict.reasons.length > 0 && <ul className="reasons-list">{verdict.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      <div className="row actions">
        <button className="primary" onClick={onNext} autoFocus>Next</button>
        <button onClick={() => setWhy(!why)} aria-expanded={why}>Why?</button>
        <button className="ghost" onClick={onUndo}>Undo</button>
      </div>
      {why && <SetupAdvicePanel advice={advice} />}
    </section>
  );
}

function SetupSummary({ state }: { state: SetupDrillState }) {
  const s = setupDrill.summary(state);
  const missed = state.history.filter((r) => !['correct', 'set-up', 'checked-out', 'skipped'].includes(r.outcome));
  return (
    <section className="summary">
      <h2>Session done</h2>
      <div className="stats">
        <div><strong>{s.successes}/{s.rounds}</strong><span>{state.config.style === 'quiz' ? 'best set-up' : 'left a finish'}</span></div>
        <div><strong>{s.successRate === null ? '–' : `${Math.round(s.successRate * 100)}%`}</strong><span>success</span></div>
      </div>
      {missed.length > 0 && (
        <>
          <h3>Worth another look</h3>
          <ul className="review">
            {missed.map((r, i) => (
              <li key={i}><a href={`#/explore/${r.start}`}>{r.start}</a><RouteChips route={r.recommended} size="sm" /><span className="muted small">→ {r.recommendedLeave}</span></li>
            ))}
          </ul>
        </>
      )}
      <div className="row actions">
        <button className="primary" onClick={() => navigate('setup-train')}>Train again</button>
        <button onClick={() => navigate('history')}>History</button>
      </div>
    </section>
  );
}
