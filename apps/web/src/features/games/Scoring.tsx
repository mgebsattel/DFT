/** Scoring trainer (phase 12): setup with where to aim for your scatter, play, and summary. */
import { useEffect, useMemo, useState } from 'react';
import { bestScoringAims, type ScoringAim } from '@dft/core';
import { SCORING_AIMS, scoring, scoringSummary, type ScoringConfig } from '@dft/modes';
import { DartInput } from '../../components/DartInput';
import { RouteChips } from '../../components/RouteChips';
import { SessionThrows } from '../../components/ThrowReport';
import { useRepos } from '../../app/repos';
import { navigate } from '../../app/router';
import { useSettings } from '../../app/profile';
import { modelOf } from '../../app/plan';
import { RoundsField, Segmented } from '../checkout-trainer/TrainerSetup';
import { startGame, useGame } from './session';
import { NewBests } from '../../components/NewBests';
import { LastSetup } from '../../app/lastSetup';
import { Again } from '../../components/Again';
import { PlayArea } from '../../components/PlayArea';

/** 180 → "180", 131.5 → "131.5". */
const avg = (v: number | null) => (v === null ? '–' : String(Math.round(v * 10) / 10));
const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);

/** The aims to offer: the usual ones plus whatever scores most for you. */
function useAims(): { ranked: readonly ScoringAim[] | null; aims: string[] } {
  const [settings] = useSettings();
  const ranked = useMemo(() => (settings ? bestScoringAims(modelOf(settings)) : null), [settings]);
  const best = ranked?.[0]?.aim;
  return { ranked, aims: best && !(SCORING_AIMS as readonly string[]).includes(best) ? [...SCORING_AIMS, best] : [...SCORING_AIMS] };
}

function WhereToAim({ ranked }: { ranked: readonly ScoringAim[] }) {
  const best = ranked[0]!;
  const t20 = ranked.find((a) => a.aim === 'T20')!;
  const show = [...ranked.slice(0, 4), ...(ranked.slice(0, 4).includes(t20) ? [] : [t20])];
  return (
    <section className="card scoring-advice" aria-label="Where to aim">
      <h2>Where to aim</h2>
      <p className="muted small">
        {best.aim === 'T20'
          ? `With your scatter T20 scores most: ${best.perVisit.toFixed(1)} per visit on average.`
          : `With your scatter ${best.aim} scores most: ${best.perVisit.toFixed(1)} per visit, T20 ${t20.perVisit.toFixed(1)}. A miss beside it scores more than the 1 and 5 beside the 20.`}
      </p>
      <ol className="aim-ranking">
        {show.map((a) => (
          <li key={a.aim} className={a === best ? 'best' : ''}>
            <span className="chip">{a.aim}</span>
            <span className="bar" style={{ '--w': `${Math.round((a.perVisit / best.perVisit) * 100)}%` } as React.CSSProperties} aria-hidden />
            <span className="muted small">{a.perVisit.toFixed(1)} per visit</span>
          </li>
        ))}
      </ol>
      <p className="muted small">From your scatter in Strategy. Throw at the board and it gets more exact.</p>
    </section>
  );
}

/** No aim: the one that scores most for you, whichever that is by then. */
const CHOICES = { aim: '', rounds: scoring.defaultConfig.rounds };
export const ScoringSetup = () => (
  <LastSetup modeId={scoring.id} defaults={CHOICES}>{(last, save) => <ScoringForm last={last} save={save} />}</LastSetup>
);

function ScoringForm({ last, save }: { last: typeof CHOICES; save(c: typeof CHOICES): Promise<void> }) {
  const repos = useRepos();
  const { ranked, aims: offered } = useAims();
  const [cfg, setCfg] = useState<ScoringConfig>({ aim: last.aim || scoring.defaultConfig.aim, rounds: last.rounds });
  const [chosen, setChosen] = useState(last.aim !== '');
  const aims = last.aim && !offered.includes(last.aim) ? [...offered, last.aim] : offered;
  const set = (p: Partial<ScoringConfig>) => setCfg((c) => ({ ...c, ...p }));
  // Start on what scores most for you, until you pick something else.
  const best = ranked?.[0]?.aim;
  useEffect(() => { if (best && !chosen) setCfg((c) => ({ ...c, aim: best })); }, [best, chosen]);
  const error = cfg.rounds !== null && (!Number.isInteger(cfg.rounds) || cfg.rounds < 1 || cfg.rounds > 500) ? 'Visits: 1 to 500.' : null;
  return (
    <div className="page setup">
      <h1>Scoring trainer</h1>
      <p className="muted">Three darts a visit at one target. Bed blocked? Switch the aim with one tap and carry on.</p>
      {ranked && <WhereToAim ranked={ranked} />}
      <fieldset>
        <legend>Visits</legend>
        <div className="field"><span>Start aim</span>
          <Segmented value={cfg.aim} options={aims.map((a) => [a, a])} onChange={(aim) => { setChosen(true); set({ aim }); }} />
        </div>
        <RoundsField value={cfg.rounds} onChange={(rounds) => set({ rounds })} label="Visits" />
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={!!error} onClick={() => void save({ aim: chosen && cfg.aim !== best ? cfg.aim : '', rounds: cfg.rounds }).then(() => startGame(repos, scoring, cfg))}>Start</button>
    </div>
  );
}

export function ScoringScreen({ id }: { id: string }) {
  const { session, state, dispatch, canUndo } = useGame(id, scoring);
  const { ranked, aims } = useAims();
  const [aim, setAim] = useState<string | null>(null);
  if (session === undefined) return <div className="page"><p className="muted">Loading…</p></div>;
  if (!session || !state) return <div className="page"><p>This game doesn't exist anymore.</p></div>;
  const c = state.config;
  const sum = scoringSummary(state);
  const last = state.visits.at(-1);
  const inVisit = last && last.darts.length < 3 ? last : null;
  const current = aim ?? last?.darts.at(-1)?.aim ?? c.aim;
  const offered = aims.includes(current) ? aims : [...aims, current];
  const visitNo = state.visits.length + (inVisit || !last ? 0 : 1) || 1;
  const head = (
    <div className="drill-bar">
      <span className="muted small">Scoring · visit {Math.min(visitNo, c.rounds ?? Infinity)}{c.rounds ? ` / ${c.rounds}` : ''}</span>
      <span className="score-pill">Ø {avg(sum.average)}</span>
    </div>
  );

  if (scoring.isFinished(state)) {
    const expected = ranked?.find((a) => a.aim === c.aim);
    const aimed = Object.entries(state.byAim).sort((a, b) => b[1].darts - a[1].darts);
    return (
      <div className="page drill game">
        {head}
        <section className="summary" aria-label="Summary">
          <h2>{sum.darts ? `Average ${avg(sum.average)}` : 'No darts this time'}</h2>
          <NewBests session={session} />
          <div className="stats">
            <div><strong>{sum.highest ?? '–'}</strong><span>best visit</span></div>
            <div><strong aria-label="100+">{sum.tons}</strong><span>100+</span></div>
            <div><strong aria-label="140+">{sum.tonForties}</strong><span>140+</span></div>
            <div><strong aria-label="180s">{sum.maxes}</strong><span>180s</span></div>
            <div><strong>{pct(sum.trebleRate)}</strong><span>in the treble</span></div>
            <div><strong>{pct(sum.numberRate)}</strong><span>on the number</span></div>
          </div>
          {expected && sum.average !== null && (
            <p className="muted small">
              A player with your scatter averages {expected.perVisit.toFixed(1)} at {c.aim}
              {ranked![0]!.aim !== c.aim && <> and {ranked![0]!.perVisit.toFixed(1)} at {ranked![0]!.aim}</>}.
            </p>
          )}
          {aimed.length > 0 && (
            <table className="doubles-table aim-table">
              <thead><tr><th scope="col">Aim</th><th scope="col">Darts</th><th scope="col">Treble</th><th scope="col">Number</th></tr></thead>
              <tbody>
                {aimed.map(([a, t]) => (
                  <tr key={a}><th scope="row">{a}</th><td>{t.darts}</td><td>{pct(t.trebles / t.darts)}</td><td>{pct(t.number / t.darts)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="row actions">
            <Again session={session} />
            <button onClick={() => navigate('stats')}>Stats</button>
          </div>
        </section>
        <SessionThrows session={session} />
      </div>
    );
  }

  const done = state.visits.filter((v) => v.darts.length === 3);
  const prev = done.at(-1);
  return (
    <div className="page drill game">
      {head}
      <PlayArea
        input={(
          <DartInput
            target={current}
            onDart={(hit, at) => dispatch({ type: 'dart', hit, aim: current, ...(at ? { at } : {}) })}
            onUndo={canUndo ? () => dispatch({ type: 'undo' }) : undefined}
          />
            )}
        after={(
          <div className="row actions">
            <button className="ghost" onClick={() => dispatch({ type: 'end' })}>End</button>
          </div>
            )}
      >
        <div className="target">
          <div className="muted small">Average</div>
          <div className="target-score" aria-label="Average">{avg(sum.average)}</div>
          <div className="muted small">
            This visit <strong aria-label="This visit">{inVisit?.total ?? 0}</strong>
            {prev && <> · last {prev.total}</>}
            {sum.tons > 0 && <> · 100+ ×{sum.tons}</>}
            {sum.maxes > 0 && <> · 180 ×{sum.maxes}</>}
          </div>
          <div className="darts-left" aria-label={`${3 - (inVisit?.darts.length ?? 0)} darts left`}>
            {Array.from({ length: 3 }, (_, i) => <span key={i} className={`dot ${i < (inVisit?.darts.length ?? 0) ? 'used' : ''}`} />)}
          </div>
          {inVisit && <div className="thrown"><RouteChips route={inVisit.darts.map((d) => d.hit)} size="sm" /></div>}
        </div>
        <div className="segmented aim-switch" role="group" aria-label="Aim">
          {offered.map((a) => (
            <button key={a} type="button" className={a === current ? 'on' : ''} aria-pressed={a === current} aria-label={`Aim ${a}`} onClick={() => setAim(a)}>{a}</button>
          ))}
        </div>
      </PlayArea>
    </div>
  );
}
