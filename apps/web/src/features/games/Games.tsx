import { useEffect, useState } from 'react';
import { LEG_MAX_SCORE, SKILL_LEVELS, gaussianModel, hitRates, legSolver, throwModelFor, type ThrowModel } from '@dft/core';
import {
  CRICKET_NUMBERS, DEFAULT_X01_CONFIG, aroundTheClock, atcAim, atcBullsNeeded, atcJumps, bobs27, bobsAim, canEnterTotal, dartsIn, botDarts, effectiveEvents, x01Strategy, cricket, isBotTurn, targetLabel, x01,
  summariseChoices, x01Choices, type ChoiceSummary,
  type AroundTheClockConfig, type Bobs27Config, type CricketConfig, type X01Config, type X01Event, type X01Hint, type X01State,
} from '@dft/modes';
import { DartInput } from '../../components/DartInput';
import { TotalPad } from '../../components/TotalPad';
import { Stepper } from '../../components/Stepper';
import { SessionThrows } from '../../components/ThrowReport';
import { LegTimeline } from '../../components/LegTimeline';
import { ChoiceSummaryView } from '../../components/ChoiceSummary';
import { useSettings } from '../../app/profile';
import { RouteChips } from '../../components/RouteChips';
import { useRepos } from '../../app/repos';
import { useProfiles } from '../../app/profiles';
import { navigate } from '../../app/router';
import { strategyConfig } from '../../app/profile';
import { Segmented } from '../checkout-trainer/TrainerSetup';
import { startGame, useGame } from './session';
import { OneTwentyOneScreen, OneTwentyOneSetup } from './OneTwentyOne';
import { ScoringScreen, ScoringSetup } from './Scoring';
import { NewBests } from '../../components/NewBests';
import { PlayArea } from '../../components/PlayArea';

const rates = (levelId: string) => {
  const l = Object.values(SKILL_LEVELS).find((x) => x.id === levelId);
  if (!l) return '';
  const h = hitRates(gaussianModel(l.sigma));
  return `T20 ${Math.round(h.t20 * 100)}%, D16 ${Math.round(h.d16 * 100)}%`;
};

const players = (text: string) => {
  const names = text.split(',').map((x) => x.trim()).filter(Boolean);
  return names.length ? names : ['You'];
};

// ─── Setup screens ─────────────────────────────────────────────────────────────

export function GameSetup({ modeId }: { modeId: string }) {
  switch (modeId) {
    case 'x01': return <X01Setup />;
    case 'around-the-clock': return <AtcSetup />;
    case '121': return <OneTwentyOneSetup />;
    case 'scoring': return <ScoringSetup />;
    case 'bobs-27': return <BobsSetup />;
    case 'cricket': return <CricketSetup />;
    default: return <div className="page"><p>Unknown game.</p></div>;
  }
}

function PlayersField({ value, onChange }: { value: string; onChange(v: string): void }) {
  return (
    <label className="field wide"><span>Players (comma separated; the first is you)</span>
      <input type="text" value={value} aria-label="Players" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

const OPPONENTS: [string, string][] = [['none', 'None'], ...Object.values(SKILL_LEVELS).map((l): [string, string] => [l.id, l.name])];

function X01Setup() {
  const repos = useRepos();
  const [cfg, setCfg] = useState<X01Config>(DEFAULT_X01_CONFIG);
  const [names, setNames] = useState('You');
  const [opponent, setOpponent] = useState('none');
  const { profiles, active } = useProfiles();
  const others = profiles.filter((p) => p.id !== active.id);
  const [linked, setLinked] = useState<string[]>([]);
  const [first, setFirst] = useState('0');
  const set = (p: Partial<X01Config>) => setCfg((c) => ({ ...c, ...p }));
  // The line-up as the game will have it: you, linked profiles, guests, then the computer.
  const level = Object.values(SKILL_LEVELS).find((l) => l.id === opponent);
  const [firstName = 'You', ...guests] = players(names);
  const joined = others.filter((p) => linked.includes(p.id));
  const humans = [firstName, ...joined.map((p) => p.name), ...guests];
  const lineUp = level ? [...humans, `Computer (${level.name})`] : humans;
  const firstThrow = first === 'random' ? 'random' : Math.min(Number(first), lineUp.length - 1);
  const error = !Number.isInteger(cfg.startScore) || cfg.startScore < 2 || cfg.startScore > 1001 ? 'Start score: 2 to 1001.' : null;
  async function start() {
    const s = await repos.settings.load();
    const all = lineUp;
    // Random is drawn now and stored, so a replay of the game starts with the same player.
    const starter = firstThrow === 'random' ? Math.floor(Math.random() * all.length) : firstThrow;
    // Which profile plays in which seat, so the game counts for every profile in it.
    const seats = joined.length ? { profiles: [active.id, ...joined.map((p) => p.id), ...guests.map(() => null), ...(level ? [null] : [])] } : {};
    await startGame(repos, x01, {
      ...cfg, players: all, ...strategyConfig(s), ...seats, firstThrow: starter,
      ...(level ? { bots: { [humans.length]: level.sigma }, seed: Math.floor(Math.random() * 2 ** 31) } : {}),
    });
  }
  return (
    <div className="page setup">
      <h1>X01</h1>
      <fieldset>
        <legend>Game</legend>
        <div className="presets">
          {[301, 501, 701].map((n) => <button key={n} type="button" className={cfg.startScore === n ? 'on' : ''} onClick={() => set({ startScore: n })}>{n}</button>)}
        </div>
        <div className="field"><span>Start score</span>
          <Stepper wide label="Start score" min={2} max={1001} value={cfg.startScore} onChange={(v) => set({ startScore: v ?? NaN })} invalid={!!error} />
        </div>
        <div className="row wrap">
          <label className="field"><span>In</span>
            <Segmented value={cfg.inRule} options={[['straight', 'Straight'], ['double', 'Double'], ['master', 'Master']]} onChange={(v) => set({ inRule: v as X01Config['inRule'] })} />
          </label>
          <label className="field"><span>Out</span>
            <Segmented value={cfg.outRule} options={[['double', 'Double'], ['master', 'Master'], ['straight', 'Straight']]} onChange={(v) => set({ outRule: v as X01Config['outRule'] })} />
          </label>
        </div>
        <div className="row wrap">
          <label className="field"><span>Legs per set (first to)</span>
            <Segmented value={String(cfg.legsToWinSet)} options={[1, 2, 3, 5].map((n) => [String(n), String(n)])} onChange={(v) => set({ legsToWinSet: Number(v) })} />
          </label>
          <label className="field"><span>Sets (first to)</span>
            <Segmented value={String(cfg.setsToWin)} options={[1, 2, 3].map((n) => [String(n), String(n)])} onChange={(v) => set({ setsToWin: Number(v) })} />
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Players</legend>
        <PlayersField value={names} onChange={setNames} />
        {others.length > 0 && (
          <div className="field">
            <span>Other profiles playing (the game counts for them too)</span>
            <div className="row wrap">
              {others.map((p) => (
                <label key={p.id} className="check">
                  <input type="checkbox" checked={linked.includes(p.id)} onChange={(e) => setLinked((l) => (e.target.checked ? [...l, p.id] : l.filter((x) => x !== p.id)))} /> {p.name}
                </label>
              ))}
            </div>
          </div>
        )}
        <label className="field"><span>Computer opponent</span>
          <Segmented value={opponent} options={OPPONENTS} onChange={setOpponent} />
        </label>
        {opponent !== 'none' && (
          <p className="muted small">
            Plays the leg engine's best aims and lands where a {Object.values(SKILL_LEVELS).find((l) => l.id === opponent)!.name.toLowerCase()} player would ({rates(opponent)}).
          </p>
        )}
        {lineUp.length > 1 && (
          <label className="field"><span>Who throws first</span>
            <Segmented
              value={String(firstThrow)}
              options={[...lineUp.map((n, i): [string, string] => [String(i), n]), ['random', 'Random']]}
              onChange={setFirst}
            />
          </label>
        )}
        {lineUp.length > 1 && <p className="muted small">After the first leg, the start alternates.</p>}
        <label className="check"><input type="checkbox" checked={cfg.hints} onChange={(e) => set({ hints: e.target.checked })} /> Show what to aim for (your strategy)</label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={!!error} onClick={() => void start()}>Start</button>
    </div>
  );
}

const ATC_VARIANTS: [string, string][] = [['step', 'Normal'], ['ring', 'Jump by ring'], ['value', 'Jump by value']];
const ATC_INTRO: Record<string, string> = {
  step: 'Hit 1, 2, 3 … 20 in order',
  ring: 'Hit the numbers in order; a double skips one number, a treble two (T3 → 6)',
  value: 'Hit the numbers in order; you go on to the number after what you scored (T3 = 9 → 10, D10 = 20 → bull)',
};

function AtcSetup() {
  const repos = useRepos();
  const [cfg, setCfg] = useState<AroundTheClockConfig>(aroundTheClock.defaultConfig);
  const [bulls, setBulls] = useState<number | null>(1);
  const jump = cfg.jump ?? 'step';
  const bullCount = cfg.includeBull && cfg.ring === 'any';
  const error = bullCount && (bulls === null || !Number.isInteger(bulls) || bulls < 1 || bulls > 20) ? 'Bulls to finish: 1 to 20.' : null;
  const start = () => {
    const { jump: _j, bulls: _b, ...rest } = cfg;
    const full: AroundTheClockConfig = { ...rest, ...(jump !== 'step' ? { jump } : {}), ...(bullCount && bulls! > 1 ? { bulls: bulls! } : {}) };
    void startGame(repos, aroundTheClock, full);
  };
  return (
    <div className="page setup">
      <h1>Around the Clock</h1>
      <p className="muted">{ATC_INTRO[jump]}{cfg.includeBull && jump === 'step' ? ', then the bull' : ''}. Fewer darts is better.</p>
      <fieldset>
        <legend>Mode</legend>
        <div className="atc-modes"><Segmented value={jump} options={ATC_VARIANTS} onChange={(v) => setCfg({ ...cfg, jump: v as NonNullable<AroundTheClockConfig['jump']>, ...(v !== 'step' ? { ring: 'any' as const } : {}) })} /></div>
        {jump === 'step' && (
          <div className="field"><span>What counts</span>
            <Segmented value={cfg.ring} options={[['any', 'Any segment'], ['double', 'Doubles only'], ['treble', 'Trebles only']]} onChange={(v) => setCfg({ ...cfg, ring: v as AroundTheClockConfig['ring'] })} />
          </div>
        )}
        <label className="check"><input type="checkbox" checked={cfg.includeBull} onChange={(e) => setCfg({ ...cfg, includeBull: e.target.checked })} /> Finish on the bull</label>
        {bullCount && (
          <div className="field"><span>Bulls to finish</span>
            <Stepper label="Bulls to finish" min={1} max={20} value={bulls} allowEmpty onChange={setBulls} invalid={!!error} />
            <span className="muted small">Outer bull counts 1, bull 2{bulls === 1 ? ': one of either finishes' : ''}.</span>
          </div>
        )}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={!!error} onClick={start}>Start</button>
    </div>
  );
}

function BobsSetup() {
  const repos = useRepos();
  const [cfg, setCfg] = useState<Bobs27Config>(bobs27.defaultConfig);
  return (
    <div className="page setup">
      <h1>Bob's 27</h1>
      <p className="muted">Start on 27. Three darts at D1, then D2 … D20{cfg.includeBull ? ' and the bull' : ''}. Every hit adds the double; a round without a hit takes it away. At 0 or below the game is over.</p>
      <fieldset>
        <legend>Rounds</legend>
        <label className="check"><input type="checkbox" checked={cfg.includeBull} onChange={(e) => setCfg({ includeBull: e.target.checked })} /> End with the bull</label>
      </fieldset>
      <button className="primary big" onClick={() => void startGame(repos, bobs27, cfg)}>Start</button>
    </div>
  );
}

function CricketSetup() {
  const repos = useRepos();
  const [names, setNames] = useState('You');
  return (
    <div className="page setup">
      <h1>Cricket</h1>
      <p className="muted">Close 20 to 15 and the bull with three marks each (double = 2, treble = 3). Extra marks score while an opponent still has the number open.</p>
      <fieldset>
        <legend>Players</legend>
        <PlayersField value={names} onChange={setNames} />
      </fieldset>
      <button className="primary big" onClick={() => void startGame(repos, cricket, { players: players(names) } satisfies CricketConfig)}>Start</button>
    </div>
  );
}

// ─── Game screens ──────────────────────────────────────────────────────────────

export function GameScreen({ id, modeId }: { id: string; modeId: string }) {
  switch (modeId) {
    case 'x01': return <X01Screen id={id} />;
    case 'around-the-clock': return <AtcScreen id={id} />;
    case '121': return <OneTwentyOneScreen id={id} />;
    case 'scoring': return <ScoringScreen id={id} />;
    case 'bobs-27': return <BobsScreen id={id} />;
    case 'cricket': return <CricketScreen id={id} />;
    default: return <div className="page"><p>Unknown game.</p></div>;
  }
}

function Missing() {
  return <div className="page"><p>This game doesn't exist anymore.</p><button onClick={() => navigate('')}>Home</button></div>;
}
function Loading() {
  return <div className="page"><p className="muted">Loading…</p></div>;
}

function Done({ title, children, again, session, extra }: { title: string; children?: React.ReactNode; again: string; extra?: React.ReactNode; session?: { id: string; createdAt: number; modeId: string; config: unknown; events: readonly unknown[]; seat?: number } }) {
  return (
    <>
      <section className="summary">
        <h2>{title}</h2>
        {session && <NewBests session={session} />}
        {children}
        <div className="row actions">
          <button className="primary" onClick={() => navigate(again)}>Play again</button>
          <button onClick={() => navigate('stats')}>Stats</button>
        </div>
      </section>
      {extra}
      {session && <SessionThrows session={session} />}
    </>
  );
}

/** The hint can take up to ~1 s on a cold cache with a throw model: compute it after the dart is shown. */
function useHint(state: X01State | null): X01Hint | null | 'pending' {
  const [hint, setHint] = useState<X01Hint | null | 'pending'>('pending');
  const p = state ? state.players[state.current] : null;
  const key = state ? `${state.current}|${p!.remaining}|${p!.opened}|${state.visit.darts.length}|${state.winner}|${state.leg}` : '';
  useEffect(() => {
    // Computed with hints off too: the suggestion is the default aim stored with each dart (phase 8).
    if (!state || isBotTurn(state)) { setHint(null); return; }
    setHint('pending');
    const t = setTimeout(() => setHint(x01.hint(state)), 0);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return hint;
}

/**
 * Solve the leg engine in small slices while the game opens, so the first hint or computer dart doesn't stall the
 * page (a cold solve to 501 takes up to ~1.5 s at beginner level).
 */
function useWarmLegEngine(state: X01State | null) {
  const cfg = state?.config;
  useEffect(() => {
    if (!cfg) return;
    const top = Math.min(cfg.startScore, LEG_MAX_SCORE);
    const models = [
      x01Strategy(cfg).throwModel, // the suggestion is computed with hints off too (default aim)
      ...Object.values(cfg.bots ?? {}).map((sigma) => gaussianModel(sigma)),
    ].filter((m): m is ThrowModel => !!m);
    if (!models.length) return;
    let n = 2;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      n = Math.min(top, n + 12);
      for (const m of models) legSolver(m, cfg.outRule).visits(n);
      if (n < top) timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [cfg]);
}

/**
 * What you aimed at for the next dart: the suggestion unless you change it. "Change aim" makes the next pad or
 * board input name the aim instead of a landing; your last own aim stays one tap away.
 */
/**
 * What the next dart is aimed at. It sits in the hint box under the route: there the suggestion is already shown, so
 * only your own aim gets a chip (`inHint`). Without hints it is its own box and names the suggestion too.
 */
function AimRow(p: { aim?: string; own: boolean; suggested?: string; lastOwn: string | null; picking: boolean; inHint: boolean; onPick(): void; onCancel(): void; onUse(aim: string): void }) {
  const repeat = p.inHint && !p.own && !!p.aim && p.aim === p.suggested;
  return (
    <div className={`aim-row ${p.inHint ? '' : 'plan'}`} role="group" aria-label="Aimed at">
      {p.picking ? (
        <div className="row spread grow" role="status" aria-label="Pick your aim">
          <span className="small">Tap the target you went for</span>
          <button type="button" className="ghost small" onClick={p.onCancel}>Cancel</button>
        </div>
      ) : (
        <>
          {repeat ? <span className="muted small">Went for something else?</span> : (
            <>
              <span className="muted small">{p.own ? 'Your aim' : 'Aimed at'}</span>
              {p.aim ? <span className={`chip ${p.own ? 'own' : ''}`}>{p.aim}</span> : <span className="muted small">…</span>}
              {!p.own && p.aim && <span className="muted small">suggested</span>}
            </>
          )}
          {p.lastOwn && p.lastOwn !== p.aim && (
            <button type="button" className="ghost small" aria-label={`Aim ${p.lastOwn}`} onClick={() => p.onUse(p.lastOwn!)}>{p.lastOwn}</button>
          )}
          {p.own && p.suggested && <button type="button" className="ghost small" onClick={() => p.onUse(p.suggested!)}>Use {p.suggested}</button>}
          <button type="button" className="small" onClick={p.onPick}>Change aim</button>
        </>
      )}
    </div>
  );
}

/** After an X01 game: what your aims cost compared with the best aim for your scatter. */
function ChoiceReport({ session }: { session: { modeId: string; config: unknown; events: readonly unknown[]; seat?: number } }) {
  const [settings] = useSettings();
  const [sum, setSum] = useState<ChoiceSummary | null | 'pending'>('pending');
  useEffect(() => {
    if (!settings) return;
    const model = throwModelFor({ throwSigma: settings.throwSigma, ...(settings.throwSpec ? { throwSpec: settings.throwSpec } : {}) }) ?? gaussianModel(settings.throwSigma);
    const t = setTimeout(() => {
      const cs = x01Choices(session, model);
      setSum(cs.length ? summariseChoices(cs) : null);
    }, 0);
    return () => clearTimeout(t);
  }, [settings, session]);
  if (sum === 'pending') return <p className="muted small" role="status">Pricing your choices…</p>;
  if (!sum) return null;
  return (
    <section className="card" aria-label="Your choices">
      <h2>Your choices</h2>
      <ChoiceSummaryView sum={sum} />
    </section>
  );
}

const isBotDart = (e: X01Event) => e.type === 'dart' && !!e.bot;

function X01Screen({ id }: { id: string }) {
  const { session, state, dispatch, canUndo, events } = useGame(id, x01);
  const hint = useHint(state);
  const botTurn = !!state && isBotTurn(state);
  const [settings, saveSettings] = useSettings();
  const entry = settings?.x01Entry ?? 'darts';
  // The aim stored with each dart: the suggestion, unless you say you went for something else.
  const suggested = hint && hint !== 'pending' && hint.kind !== 'score' ? hint.route[0] : undefined;
  const [ownAim, setOwnAim] = useState<string | null>(null);
  const [lastOwn, setLastOwn] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const aim = ownAim ?? suggested;
  function throwDart(hit: string, at?: { x: number; y: number }) {
    if (picking) {
      // This input names the aim, not a landing.
      if (hit !== 'Miss') { setOwnAim(hit === suggested ? null : hit); if (hit !== suggested) setLastOwn(hit); }
      setPicking(false);
      return;
    }
    dispatch({ type: 'dart', hit, ...(at ? { at } : {}), ...(aim ? { aim } : {}), ...(ownAim && ownAim !== suggested ? { ownAim: true } : {}) });
    setOwnAim(null);
  }
  useWarmLegEngine(state);
  // The computer throws its darts one at a time, so you can follow them.
  useEffect(() => {
    if (!state || !botTurn) return;
    const t = setTimeout(() => {
      const [hit] = botDarts(state);
      if (hit) dispatch({ type: 'dart', hit, bot: true });
    }, 450);
    return () => clearTimeout(t);
  }, [botTurn, events.length]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Undo takes back the computer's darts together with your last one. */
  function undo() {
    // Count over the darts that still stand (earlier undos already removed some).
    const live = effectiveEvents<X01Event>(events);
    let n = 0;
    while (n < live.length && isBotDart(live[live.length - 1 - n]!)) n++;
    const count = Math.min(live.length, n + 1);
    dispatch(...Array.from({ length: count }, () => ({ type: 'undo' as const })));
  }
  if (session === undefined) return <Loading />;
  if (!session || !state) return <Missing />;
  const cfg = state.config;
  // The hint and your aim share one box (the aim row only while you enter single darts).
  const showHint = cfg.hints && !!hint;
  const showAim = !botTurn && state.players[state.current]!.opened && !(entry === 'total' && canEnterTotal(state));
  const avg = (i: number) => {
    const v = state.visits.filter((x) => x.player === i);
    const d = v.reduce((n, x) => n + dartsIn(x), 0);
    return d ? ((v.reduce((n, x) => n + x.scored, 0) / d) * 3).toFixed(1) : '–';
  };
  const winner = state.winner !== null ? state.players[state.winner]!.name : null;
  const input = entry === 'total' && !botTurn && canEnterTotal(state) ? (
    <TotalPad
      remaining={state.players[state.current]!.remaining}
      outRule={cfg.outRule}
      onVisit={(v) => dispatch({ type: 'visit', ...v })}
      onUndo={canUndo ? undo : undefined}
    />
  ) : (
    <>
      {entry === 'total' && !botTurn && (
        <p className="muted small">
          {state.visit.darts.length ? 'Finish this visit dart by dart.' : `Get in with a ${cfg.inRule === 'double' ? 'double' : 'double or treble'} dart by dart first.`}
        </p>
      )}
      <DartInput
        disabled={botTurn}
        aim={picking}
        {...(aim ? { target: aim } : {})}
        onDart={throwDart}
        onUndo={canUndo && !botTurn ? () => { setOwnAim(null); setPicking(false); undo(); } : undefined}
      />
    </>
  );
  const scoreboard = (
    <section className="scoreboard" aria-label="Scores">
      {state.players.map((p, i) => (
        <div key={i} className={`player ${i === state.current && !winner ? 'on' : ''}`} aria-label={`${p.name}: ${p.remaining} left`}>
          <div className="player-name">{p.name}{!p.opened && <span className="muted small"> · not in</span>}</div>
          <div className="player-score">{p.remaining}</div>
          <div className="muted small">{cfg.setsToWin > 1 ? `Sets ${p.sets} · ` : ''}Legs {p.legs} · Avg {avg(i)}</div>
        </div>
      ))}
    </section>
  );
  return (
    <div className="page drill game">
      <div className="drill-bar">
        <span className="muted small">{cfg.startScore} · {cfg.inRule !== 'straight' ? `${cfg.inRule} in · ` : ''}{cfg.outRule} out{cfg.setsToWin > 1 ? ` · first to ${cfg.setsToWin} sets` : ''}{cfg.legsToWinSet > 1 ? ` · ${cfg.legsToWinSet} legs` : ''}</span>
        <span className="score-pill">Leg {state.leg + 1}</span>
      </div>
      {winner ? (
        <>
        {scoreboard}
        <Done title={`${state.winner === (session?.seat ?? 0) ? 'You win' : `${winner} wins`}!`} again="play/x01" session={session} extra={<><LegTimeline state={state} seat={session?.seat ?? 0} /><ChoiceReport session={session} /></>}>
          <p className="muted">Your 3-dart average {avg(session?.seat ?? 0)} · {state.visits.filter((v) => v.player === (session?.seat ?? 0) && v.result === 'checkout').length} legs won</p>
        </Done>
        </>
      ) : (
        <PlayArea input={input}>
          {scoreboard}
          <div className="plan">
            <span className="muted small">{state.players[state.current]!.name} · dart {state.visit.darts.length + 1}</span>
            <RouteChips route={state.visit.darts} size="sm" placeholder="–" />
          </div>
          {(showHint || showAim) && (
            <div className={showHint ? 'plan aim-panel' : 'aim-panel solo'}>
              {showHint && (hint === 'pending' ? (
                <div className="aim-panel-row" role="status" aria-label="Hint"><span className="muted small">…</span></div>
              ) : hint && (
                <div className="aim-panel-row" role="status" aria-label="Hint">
                  {hint.kind === 'checkout' && <><span className="muted small">Checkout</span><RouteChips route={hint.route} /></>}
                  {hint.kind === 'setup' && <><span className="muted small">Aim</span><RouteChips route={hint.route} /><span className="muted small">→ {hint.leave}{hint.visits ? ` · ~${hint.visits.toFixed(1)} visits` : ''}</span></>}
                  {hint.kind === 'score' && <span className="muted small">{state.players[state.current]!.opened ? 'Score as much as you can' : `Get in: hit a ${cfg.inRule === 'double' ? 'double' : 'double or treble'}`}</span>}
                  {hint.kind !== 'score' && <a className="small" href={`#/explore/${state.players[state.current]!.remaining}`}>Why?</a>}
                </div>
              ))}
              {showAim && (
                <AimRow
                  aim={aim} own={!!ownAim} suggested={suggested} lastOwn={lastOwn} picking={picking}
                  inHint={showHint && !!hint && hint !== 'pending' && hint.kind !== 'score'}
                  onPick={() => setPicking(true)} onCancel={() => setPicking(false)}
                  onUse={(a) => { setOwnAim(a === suggested ? null : a); setPicking(false); }}
                />
              )}
            </div>
          )}
          <div className="segmented small entry-toggle" role="radiogroup" aria-label="Enter">
            {(['darts', 'total'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={entry === m} className={entry === m ? 'on' : ''} onClick={() => void saveSettings({ x01Entry: m })}>
                {m === 'darts' ? 'Single darts' : 'Visit total'}
              </button>
            ))}
          </div>
        </PlayArea>
      )}
    </div>
  );
}

function AtcScreen({ id }: { id: string }) {
  const { session, state, dispatch, canUndo } = useGame(id, aroundTheClock);
  if (session === undefined) return <Loading />;
  if (!session || !state) return <Missing />;
  const s = aroundTheClock.summary(state);
  const jumps = state.target === null ? null : atcJumps(state.config, state.target);
  return (
    <div className="page drill game">
      <div className="drill-bar">
        <span className="muted small">Around the Clock · {state.config.jump === 'ring' ? 'jump by ring' : state.config.jump === 'value' ? 'jump by value' : state.config.ring === 'any' ? 'any segment' : `${state.config.ring}s`}{(state.config.bulls ?? 1) > 1 && state.config.includeBull ? ` · ${state.config.bulls} bulls` : ''}</span>
        <span className="score-pill">{state.darts} darts · {state.hits} hit</span>
      </div>
      {state.target === null ? (
        <Done title={`Done in ${state.darts} darts`} again="play/around-the-clock" session={session}>
          <p className="muted">Hit rate {s.successRate === null ? '–' : `${Math.round(s.successRate * 100)}%`}. Slowest: {[...state.perTarget].sort((a, b) => b.darts - a.darts).slice(0, 3).map((t) => `${targetLabel(t.target, state.config.ring)} (${t.darts})`).join(', ')}</p>
        </Done>
      ) : (
        <PlayArea input={(
          <DartInput
            {...(atcAim(state.target!, state.config.ring, state.config.jump) ? { target: atcAim(state.target!, state.config.ring, state.config.jump)! } : {})}
            onDart={(hit, at) => { const aim = atcAim(state.target!, state.config.ring, state.config.jump); dispatch({ type: 'dart', hit, ...(aim ? { aim } : {}), ...(at ? { at } : {}) }); }}
            onUndo={canUndo ? () => dispatch({ type: 'undo' }) : undefined}
          />
        )}>
          <div className="target">
            <div className="muted small">Target</div>
            <div className="target-score" aria-label="Target">{targetLabel(state.target, state.config.ring)}</div>
            <div className="muted small">
              {state.config.targets && <>{state.perTarget.length + 1} of {state.config.targets.length} · </>}
              {state.dartsOnTarget} dart{state.dartsOnTarget === 1 ? '' : 's'} on this one
            </div>
            {state.target === 25 && atcBullsNeeded(state.config) > 1 && (
              <div className="small" aria-label="Bulls">{state.bullPoints} of {atcBullsNeeded(state.config)} <span className="muted">(outer 1, bull 2)</span></div>
            )}
            {jumps && (
              <div className="small atc-jumps" aria-label="Jumps">
                {(['single', 'double', 'treble'] as const).map((r) => (
                  <span key={r}>{r[0]!.toUpperCase() + r.slice(1)} → {jumps[r] === null ? 'done' : targetLabel(jumps[r]!, 'any')}</span>
                ))}
              </div>
            )}
          </div>
        </PlayArea>
      )}
    </div>
  );
}

function BobsScreen({ id }: { id: string }) {
  const { session, state, dispatch, canUndo } = useGame(id, bobs27);
  if (session === undefined) return <Loading />;
  if (!session || !state) return <Missing />;
  const target = state.target;
  return (
    <div className="page drill game">
      <div className="drill-bar">
        <span className="muted small">Bob's 27</span>
        <span className="score-pill" aria-label="Score">{state.score}</span>
      </div>
      {target === null ? (
        <Done title={state.bust ? `Out at ${state.rounds.at(-1)!.target === 25 ? 'Bull' : `D${state.rounds.at(-1)!.target}`}` : `Final score ${state.score}`} again="play/bobs-27" session={session}>
          <p className="muted">{state.rounds.reduce((n, r) => n + r.hits, 0)} doubles hit from {state.rounds.length * 3} darts.</p>
        </Done>
      ) : (
        <PlayArea
          input={(
            <DartInput
              target={bobsAim(target)}
              onDart={(hit, at) => dispatch({ type: 'dart', hit, aim: bobsAim(target), ...(at ? { at } : {}) })}
              onUndo={canUndo ? () => dispatch({ type: 'undo' }) : undefined}
            />
          )}
          after={state.rounds.length > 0 && (
            <ul className="review">
              {[...state.rounds].reverse().slice(0, 5).map((r, i) => (
                <li key={i}><span>{r.target === 25 ? 'Bull' : `D${r.target}`}</span><span className="muted small">{r.hits} hit{r.hits === 1 ? '' : 's'}</span><strong>{r.score}</strong></li>
              ))}
            </ul>
          )}
        >
          <div className="target">
            <div className="muted small">Three darts at</div>
            <div className="target-score" aria-label="Target">{target === 25 ? 'Bull' : `D${target}`}</div>
            <div className="muted small">A hit is worth {target === 25 ? 50 : target * 2}; no hit costs {target === 25 ? 50 : target * 2}.</div>
          </div>
          {state.pending.length === 0 && (
            <div className="row actions hits" aria-label="Count hits">
              {[0, 1, 2, 3].map((h) => (
                <button key={h} className={h ? 'primary' : ''} onClick={() => dispatch({ type: 'round', hits: h })}>{h === 1 ? '1 hit' : `${h} hits`}</button>
              ))}
            </div>
          )}
          <p className="muted small">{state.pending.length ? `Dart ${state.pending.length + 1} of 3` : 'Count your hits, or enter each dart (the Board shows where they land):'}</p>
        </PlayArea>
      )}
    </div>
  );
}

const MARK = ['', '/', '✕', 'Ⓧ'];

function CricketScreen({ id }: { id: string }) {
  const { session, state, dispatch, canUndo } = useGame(id, cricket);
  if (session === undefined) return <Loading />;
  if (!session || !state) return <Missing />;
  const sum = cricket.summary(state);
  const winner = state.winner !== null ? state.players[state.winner]!.name : null;
  const table = (
    <div className="table-wrap">
      <table className="cricket" aria-label="Cricket board">
        <thead><tr><th />{state.players.map((p, i) => <th key={i} className={i === state.current ? 'on' : ''}>{p.name}</th>)}</tr></thead>
        <tbody>
          {CRICKET_NUMBERS.map((n) => (
            <tr key={n}>
              <th>{n === 25 ? 'Bull' : n}</th>
              {state.players.map((p, i) => {
                const m = p.marks[n] ?? 0;
                return <td key={i} aria-label={`${p.name}, ${n === 25 ? 'bull' : n}: ${m >= 3 ? 'closed' : `${m} mark${m === 1 ? '' : 's'}`}`}>{MARK[m]}</td>;
              })}
            </tr>
          ))}
          <tr><th>Points</th>{state.players.map((p, i) => <td key={i} className="num">{p.points}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="page drill game">
      <div className="drill-bar">
        <span className="muted small">Cricket</span>
        <span className="score-pill">{state.players[state.current]!.name} · dart {state.visitDarts.length + 1}</span>
      </div>
      {winner ? (
        <>
        {table}
        <Done title={`${winner === 'You' ? 'You win' : `${winner} wins`}!`} again="play/cricket" session={session}>
          <p className="muted">Marks per round: {sum.marksPerRound === null ? '–' : (sum.marksPerRound as number).toFixed(2)}</p>
        </Done>
        </>
      ) : (
        <PlayArea input={<DartInput onDart={(hit, at) => dispatch({ type: 'dart', hit, ...(at ? { at } : {}) })} onUndo={canUndo ? () => dispatch({ type: 'undo' }) : undefined} />}>{table}</PlayArea>
      )}
    </div>
  );
}
