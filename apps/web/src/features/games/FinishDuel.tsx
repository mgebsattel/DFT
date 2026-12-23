/** Finish duel (phase 35): race the computer to check out the same finish. Setup and play screens. */
import { useState } from 'react';
import { SKILL_LEVELS, gaussianModel } from '@dft/core';
import { duelBotDart, duelFinishes, finishDuel, strategyOptions, undoCount, type DuelPlayer, type DuelRound, type FinishDuelConfig } from '@dft/modes';
import type { Settings } from '@dft/storage';
import { NextPractice } from '../../components/Practice';
import { AimRow, useOwnAim } from '../../components/AimRow';
import { DartInput } from '../../components/DartInput';
import { NewBests } from '../../components/NewBests';
import { PlayArea } from '../../components/PlayArea';
import { RouteChips } from '../../components/RouteChips';
import { RouteExplainer } from '../../components/RouteExplainer';
import { Stepper } from '../../components/Stepper';
import { SessionThrows } from '../../components/ThrowReport';
import { strategyConfig, useSettings } from '../../app/profile';
import { useRepos } from '../../app/repos';
import { navigate } from '../../app/router';
import { PRESETS, Segmented } from '../checkout-trainer/TrainerSetup';
import { DecisionTree } from '../explore/DecisionTree';
import { evenOpponent, ratesText, useComputerThrows, useWarmLegEngine } from './computer';
import { startGame, useGame } from './session';

const LEVELS = Object.values(SKILL_LEVELS);
const OPPONENTS: [string, string][] = [['you', 'Your level'], ...LEVELS.map((l): [string, string] => [l.id, l.name])];
const computer = (c: FinishDuelConfig) => `Computer (${c.opponent.name})`;

/** The opponent a choice stands for: a level, or a player who scatters as much as you do. */
function opponentFor(choice: string, s: Settings): FinishDuelConfig['opponent'] {
  const level = LEVELS.find((l) => l.id === choice);
  if (level) return { name: level.name, sigma: level.sigma };
  return evenOpponent(s);
}

export function FinishDuelSetup() {
  const repos = useRepos();
  const [settings] = useSettings();
  const [cfg, setCfg] = useState<FinishDuelConfig>(finishDuel.defaultConfig);
  const [opponent, setOpponent] = useState('you');
  const [first, setFirst] = useState('0');
  const set = (p: Partial<FinishDuelConfig>) => setCfg((c) => ({ ...c, ...p }));
  const error = !(cfg.min >= 2 && cfg.max <= 170) ? 'Finishes: 2 to 170.'
    : cfg.min > cfg.max ? 'The lowest finish is above the highest.'
    : !duelFinishes(cfg).length ? 'No finishes in this range.' : null;
  async function start() {
    const s = await repos.settings.load();
    await startGame(repos, finishDuel, {
      ...cfg, ...strategyConfig(s), opponent: opponentFor(opponent, s), seed: Math.floor(Math.random() * 2 ** 31),
      // Random is drawn now and stored, so a replay starts with the same player.
      firstThrow: (first === 'random' ? Math.floor(Math.random() * 2) : Number(first)) as DuelPlayer,
    });
  }
  const rival = settings && opponentFor(opponent, settings);
  return (
    <div className="page setup">
      <h1>Finish duel</h1>
      <p className="muted">
        You and the computer start on the same finish and take turns of three darts. The first to check out wins the round.
      </p>
      <fieldset>
        <legend>Finishes</legend>
        <div className="presets">
          {PRESETS[1]!.map(([l, lo, hi]) => (
            <button key={l} type="button" className={cfg.min === lo && cfg.max === hi ? 'on' : ''} onClick={() => set({ min: lo, max: hi })}>{l}</button>
          ))}
        </div>
        <div className="row">
          <div className="field"><span>From</span>
            <Stepper label="Lowest finish" min={2} max={170} value={cfg.min} onChange={(v) => set({ min: v ?? NaN })} invalid={!!error} />
          </div>
          <div className="field"><span>To</span>
            <Stepper label="Highest finish" min={2} max={170} value={cfg.max} onChange={(v) => set({ max: v ?? NaN })} invalid={!!error} />
          </div>
        </div>
      </fieldset>
      <fieldset>
        <legend>Duel</legend>
        <div className="field"><span>Computer</span>
          <Segmented value={opponent} options={OPPONENTS} onChange={setOpponent} />
        </div>
        {rival && (
          <p className="muted small">
            {opponent === 'you'
              ? settings.skillSource === 'calibrated' ? 'Scatters as much as your own darts do' : 'Uses the skill level from your Strategy page, because your darts aren\'t measured yet'
              : `Lands where a ${rival.name.toLowerCase()} player would`} ({ratesText(rival.sigma)}).
          </p>
        )}
        <div className="field"><span>Rounds to win</span>
          <Segmented value={String(cfg.target)} options={[1, 3, 5, 10].map((n) => [String(n), String(n)])} onChange={(v) => set({ target: Number(v) })} />
        </div>
        <div className="field"><span>Who throws first</span>
          <Segmented value={first} options={[['0', 'You'], ['1', 'Computer'], ['random', 'Random']]} onChange={setFirst} />
        </div>
        <p className="muted small">After the first round, the start alternates.</p>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={!!error} onClick={() => void start()}>Start</button>
    </div>
  );
}

const dartsText = (n: number) => `${n} dart${n === 1 ? '' : 's'}`;
const roundText = (r: DuelRound) => `${r.winner === 0 ? 'You' : 'The computer'} checked out ${r.finish} in ${dartsText(r.darts[r.winner])}`;

export function FinishDuelScreen({ id }: { id: string }) {
  const { session, state, dispatch, events } = useGame(id, finishDuel);
  const [why, setWhy] = useState(false);
  const [tree, setTree] = useState(false);
  const cfg = state?.config;
  const turn = state?.current ?? null;
  const botTurn = turn?.player === 1;
  useWarmLegEngine(cfg, cfg?.max ?? 0, cfg?.outRule ?? 'double', cfg ? [gaussianModel(cfg.opponent.sigma), strategyOptions(cfg).throwModel] : []);
  useComputerThrows(botTurn, events.length, () => {
    const hit = state && duelBotDart(state);
    if (hit) dispatch({ type: 'dart', hit, bot: true });
  });
  const plan = state ? finishDuel.plan(state) : null;
  const own = useOwnAim(plan?.[0]);
  if (session === undefined) return <div className="page"><p className="muted">Loading…</p></div>;
  if (!session || !state || !cfg) return <div className="page"><p>This game doesn't exist anymore.</p></div>;

  const [mine, theirs] = state.score;
  const head = (
    <div className="drill-bar">
      <span className="muted small">Finish duel · {cfg.min === cfg.max ? cfg.min : `${cfg.min}–${cfg.max}`} · first to {cfg.target}</span>
      <span className="score-pill">{turn ? `Round ${state.history.length + 1} · ` : ''}{mine}–{theirs}</span>
    </div>
  );
  if (!turn) {
    const sum = finishDuel.summary(state);
    const onFinish = state.visits.filter((v) => v.player === 0);
    const outs = onFinish.filter((v) => v.result === 'checkout').length;
    return (
      <div className="page drill game">
        {head}
        <section className="summary">
          <h2>{state.winner === null ? `Stopped at ${mine}–${theirs}` : state.winner === 0 ? `You win ${mine}–${theirs}` : `${computer(cfg)} wins ${theirs}–${mine}`}</h2>
          <NewBests session={session} />
          <div className="stats">
            <div><strong>{mine}/{state.history.length}</strong><span>rounds won</span></div>
            <div><strong>{outs}/{onFinish.length}</strong><span>visits checked out</span></div>
            {sum.highest != null && <div><strong>{sum.highest as number}</strong><span>highest checkout</span></div>}
            {sum.dartsPerCheckout != null && <div><strong>{(sum.dartsPerCheckout as number).toFixed(1)}</strong><span>darts per round won</span></div>}
          </div>
          {state.history.length > 0 && (
            <>
              <h3>Rounds</h3>
              <ol className="ladder" aria-label="Rounds">
                {state.history.map((r, i) => (
                  <li key={i} className={r.winner === 0 ? 'ok' : 'miss'}>
                    <a href={`#/explore/${r.finish}`}>{r.finish}</a>
                    <span className="small">{r.winner === 0 ? '✓ You' : '✗ Computer'} in {dartsText(r.darts[r.winner])}</span>
                    <span className="muted small">{r.first === 0 ? 'you' : 'computer'} threw first</span>
                  </li>
                ))}
              </ol>
            </>
          )}
          <div className="row actions">
            <button className="primary" onClick={() => navigate('play/finish-duel')}>Play again</button>
            <NextPractice session={session} />
            <button onClick={() => navigate('stats')}>Stats</button>
          </div>
        </section>
        <SessionThrows session={session} />
      </div>
    );
  }

  const explanation = why || tree ? finishDuel.explainCurrent(state) : null;
  const last = state.history.at(-1);
  // Until a side has thrown in its visit, show the visit it threw before.
  const lastVisit = state.visits.at(-1);
  const shown = turn.thrown.length || !lastVisit || lastVisit.round !== state.history.length ? { player: turn.player, darts: turn.thrown, bust: false }
    : { player: lastVisit.player, darts: lastVisit.darts, bust: lastVisit.result === 'bust' };
  const undos = undoCount(events);
  return (
    <div className="page drill game">
      {head}
      <PlayArea
        input={(
          <DartInput
            disabled={botTurn}
            aim={own.picking}
            {...(own.aim ? { target: own.aim } : {})}
            onDart={(hit, at) => { const dart = own.take(hit, at); if (dart) dispatch({ type: 'dart', ...dart }); }}
            onUndo={undos && !botTurn ? () => { own.reset(); dispatch(...Array.from({ length: undos }, () => ({ type: 'undo' as const }))); } : undefined}
          />
        )}
        after={<div className="row actions"><button className="ghost" onClick={() => dispatch({ type: 'end' })}>End duel</button></div>}
      >
        {last && <p className={`ladder-last ${last.winner === 0 ? 'ok' : 'miss'}`} role="status" aria-label="Last round">{roundText(last)}</p>}
        <section className="scoreboard" aria-label="Scores">
          {(['You', computer(cfg)] as const).map((name, i) => (
            <div key={i} className={`player ${turn.player === i ? 'on' : ''}`} aria-label={`${name}: ${turn.remaining[i as DuelPlayer]} left`}>
              <div className="player-name">{name}</div>
              <div className="player-score">{turn.remaining[i as DuelPlayer]}</div>
              <div className="muted small">Rounds {state.score[i as DuelPlayer]} · {dartsText(turn.darts[i as DuelPlayer])}</div>
            </div>
          ))}
        </section>
        <div className="plan duel-visit" role="status" aria-label="Visit">
          <span className="muted small">{shown.player === 0 ? 'You' : 'Computer'}{shown.bust ? ' · bust' : ''}</span>
          <RouteChips route={shown.darts} size="sm" placeholder="–" />
        </div>
        <div className="plan aim-panel compact duel-plan">
          <div className="aim-panel-row">
          <span className="muted small">{botTurn ? 'The computer is throwing' : turn.thrown.length ? 'New plan' : 'Your plan'}</span>
          {!botTurn && (
            <>
              <RouteChips route={plan} />
              <button className="ghost small" onClick={() => setWhy(!why)} aria-expanded={why}>Why?</button>
              <button className="ghost small" onClick={() => setTree(!tree)} aria-expanded={tree}>If I miss?</button>
            </>
          )}
          </div>
          {!botTurn && <AimRow {...own.row} inHint />}
        </div>
        {why && explanation && <RouteExplainer explanation={explanation} />}
        {why && !botTurn && !explanation && <p className="muted small">No finish with the darts left in this visit: leave a good one for the next.</p>}
        {tree && explanation && <DecisionTree score={turn.remaining[0]} darts={turn.dartsLeft} opts={strategyOptions(cfg)} explanation={explanation} />}
      </PlayArea>
    </div>
  );
}
