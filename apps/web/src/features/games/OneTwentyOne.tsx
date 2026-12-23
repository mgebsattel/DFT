/** 121 (phase 9): a checkout ladder. Setup and play screens. */
import { useState } from 'react';
import { oneTwentyOne, type OneTwentyOneConfig, type OneTwentyOneState } from '@dft/modes';
import { NextPractice } from '../../components/Practice';
import { useOwnAim } from '../../components/AimRow';
import { PlanPanel } from '../../components/PlanPanel';
import { DartInput } from '../../components/DartInput';
import { RouteChips } from '../../components/RouteChips';
import { SessionThrows } from '../../components/ThrowReport';
import { Stepper } from '../../components/Stepper';
import { useRepos } from '../../app/repos';
import { navigate } from '../../app/router';
import { strategyConfig, useSettings } from '../../app/profile';
import { RoundsField, Segmented } from '../checkout-trainer/TrainerSetup';
import { strategyOptions } from '@dft/modes';
import { NewBests } from '../../components/NewBests';
import { startGame, useGame } from './session';
import { OutRuleNote } from '../../components/OutRuleNote';
import { LastSetup } from '../../app/lastSetup';
import { Again } from '../../components/Again';
import { PlayArea } from '../../components/PlayArea';

const MAX_START = { 1: 170, 2: 340, 3: 501 } as const;
const ON_MISS: [OneTwentyOneConfig['onMiss'], string][] = [['safe', 'Back to your last checkout'], ['stay', 'Same target again'], ['start', 'Back to the start']];
const missText = (c: OneTwentyOneConfig) => ON_MISS.find(([k]) => k === c.onMiss)![1].toLowerCase();

const choices = ({ start, visits, onMiss, rounds }: OneTwentyOneConfig) => ({ start, visits, onMiss, rounds });
type Choices = ReturnType<typeof choices>;
export const OneTwentyOneSetup = () => (
  <LastSetup modeId={oneTwentyOne.id} defaults={choices(oneTwentyOne.defaultConfig)}>{(last, save) => <OneTwentyOneForm last={last} save={save} />}</LastSetup>
);

function OneTwentyOneForm({ last, save }: { last: Choices; save(c: Choices): Promise<void> }) {
  const repos = useRepos();
  const [settings] = useSettings();
  const [cfg, setCfg] = useState<OneTwentyOneConfig>({ ...oneTwentyOne.defaultConfig, ...last, ...(ON_MISS.some(([k]) => k === last.onMiss) ? {} : { onMiss: oneTwentyOne.defaultConfig.onMiss }) });
  const set = (p: Partial<OneTwentyOneConfig>) => setCfg((c) => ({ ...c, ...p }));
  const max = MAX_START[cfg.visits];
  const error = !Number.isInteger(cfg.start) || cfg.start < 2 || cfg.start > max ? `Start: 2 to ${max}.`
    : cfg.rounds !== null && (!Number.isInteger(cfg.rounds) || cfg.rounds < 1 || cfg.rounds > 500) ? 'Targets: 1 to 500.' : null;
  async function start() {
    await save(choices(cfg));
    const s = await repos.settings.load();
    await startGame(repos, oneTwentyOne, { ...cfg, outRule: s.outRule, ...strategyConfig(s) });
  }
  return (
    <div className="page setup">
      <h1>121</h1>
      <p className="muted">
        Check out {cfg.start} in {cfg.visits * 3} darts and the next target is one higher. Miss, and it's {missText(cfg)}.
        How high can you climb?
      </p>
      <fieldset>
        <legend>Ladder</legend>
        <div className="presets">
          {[61, 81, 101, 121, 141].map((n) => <button key={n} type="button" className={cfg.start === n ? 'on' : ''} onClick={() => set({ start: n })}>{n}</button>)}
        </div>
        <div className="field"><span>Start</span>
          <Stepper label="Start target" min={2} max={max} value={cfg.start} onChange={(v) => set({ start: v ?? NaN })} invalid={!!error && error.startsWith('Start')} />
        </div>
        <div className="field"><span>Darts per target</span>
          <Segmented value={String(cfg.visits)} options={[['1', '3'], ['2', '6'], ['3', '9']]} onChange={(v) => set({ visits: Number(v) as OneTwentyOneConfig['visits'] })} />
        </div>
        <div className="field"><span>After a miss</span>
          <Segmented value={cfg.onMiss} options={ON_MISS} onChange={(v) => set({ onMiss: v as OneTwentyOneConfig['onMiss'] })} />
        </div>
        <RoundsField value={cfg.rounds} onChange={(rounds) => set({ rounds })} label="Targets" />
        {settings && <OutRuleNote rule={settings.outRule} />}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={!!error} onClick={() => void start()}>Start</button>
    </div>
  );
}

function lastText(s: OneTwentyOneState): string | null {
  const a = s.history.at(-1);
  if (!a) return null;
  if (a.checkedOut) return `${a.target} checked out in ${a.darts} dart${a.darts === 1 ? '' : 's'}: up to ${s.target}`;
  return s.target === a.target ? `${a.target} missed: try it again` : `${a.target} missed: back to ${s.target}`;
}

export function OneTwentyOneScreen({ id }: { id: string }) {
  const { session, state, dispatch, canUndo, events } = useGame(id, oneTwentyOne);
  const plan = state ? oneTwentyOne.advice(state) : null;
  const own = useOwnAim(plan?.route[0]);
  if (session === undefined) return <div className="page"><p className="muted">Loading…</p></div>;
  if (!session || !state) return <div className="page"><p>This game doesn't exist anymore.</p></div>;
  const c = state.config;
  const sum = oneTwentyOne.summary(state);
  const cur = state.current;
  const rounds = c.rounds ? ` / ${c.rounds}` : '';
  const head = (
    <div className="drill-bar">
      <span className="muted small">121 · from {c.start} · {c.visits * 3} darts per target</span>
      <span className="score-pill">Target {Math.min(state.history.length + (cur ? 1 : 0), c.rounds ?? Infinity)}{rounds} · ✓ {sum.successes}</span>
    </div>
  );
  if (!cur) {
    const highest = sum.highest as number | null;
    return (
      <div className="page drill game">
        {head}
        <section className="summary">
          <h2>{highest === null ? 'No checkout this time' : `Highest checkout ${highest}`}</h2>
          <NewBests session={session} />
          <div className="stats">
            <div><strong>{sum.successes}/{sum.rounds}</strong><span>checked out</span></div>
            <div><strong>{sum.successRate === null ? '–' : `${Math.round(sum.successRate * 100)}%`}</strong><span>success</span></div>
            {sum.dartsPerCheckout != null && <div><strong>{(sum.dartsPerCheckout as number).toFixed(1)}</strong><span>darts per checkout</span></div>}
          </div>
          <h3>Your ladder</h3>
          <ol className="ladder">
            {state.history.map((a, i) => (
              <li key={i} className={a.checkedOut ? 'ok' : 'miss'}>
                <a href={`#/explore/${Math.min(a.target, 170)}`}>{a.target}</a>
                <span className="muted small">{a.checkedOut ? `✓ ${a.darts} darts` : '✗'}</span>
                <RouteChips route={a.thrown} size="sm" />
              </li>
            ))}
          </ol>
          <div className="row actions">
            <Again session={session} />
            <NextPractice session={session} />
            <button onClick={() => navigate('stats')}>Stats</button>
          </div>
        </section>
        <SessionThrows session={session} />
      </div>
    );
  }
  const inVisit = 3 - cur.dartsLeft;
  const last = lastText(state);
  return (
    <div className="page drill game">
      {head}
      <PlayArea
        input={(
          <DartInput
            aim={own.picking}
            {...(own.aim ? { target: own.aim } : {})}
            onDart={(hit, at) => { const dart = own.take(hit, at); if (dart) dispatch({ type: 'dart', ...dart }); }}
            onUndo={canUndo ? () => { own.reset(); dispatch({ type: 'undo' }); } : undefined}
          />
            )}
        after={(
          <div className="row actions">
            <button className="ghost" onClick={() => dispatch({ type: 'end' })}>End game</button>
          </div>
            )}
      >
        {last && <p className={`ladder-last ${state.history.at(-1)!.checkedOut ? 'ok' : 'miss'}`} role="status" aria-label="Last target">{last}</p>}
        <div className="target">
          <div className="muted small">Target <strong aria-label="Target">{state.target}</strong>{state.safe !== state.target && <> · last checkout {state.safe}</>}</div>
          <div className="target-score" aria-label="Remaining">{cur.remaining}</div>
          <div className="muted small" aria-label="Visit">Visit {cur.visit} of {c.visits}</div>
          <div className="darts-left" aria-label={`${cur.dartsLeft} darts left`}>
            {Array.from({ length: 3 }, (_, i) => <span key={i} className={`dot ${i < inVisit ? 'used' : ''}`} />)}
          </div>
          {inVisit > 0 && <div className="thrown"><RouteChips route={cur.thrown.slice(-inVisit)} size="sm" /></div>}
        </div>
        <PlanPanel plan={plan} score={cur.remaining} darts={cur.dartsLeft} opts={strategyOptions(c)} position={events.length} own={own} />
      </PlayArea>
    </div>
  );
}
