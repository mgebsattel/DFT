/** Cricket: set-up, the board of marks with a suggested aim, a computer opponent (phase 40), and the summary. */
import { useMemo, useState } from 'react';
import {
  CRICKET_NUMBERS, cricket, cricketAim, cricketBotDart, cricketModel, isCricketBotTurn, marksPerRound, undoCount,
  type CricketAim, type CricketState,
} from '@dft/modes';
import { AimRow, useOwnAim, type OwnAim } from '../../components/AimRow';
import { DartInput } from '../../components/DartInput';
import { PlayArea } from '../../components/PlayArea';
import { RouteChips } from '../../components/RouteChips';
import { LastSetup } from '../../app/lastSetup';
import { scatterConfig } from '../../app/profile';
import { useRepos } from '../../app/repos';
import { useComputerThrows } from './computer';
import { Done, Loading, Missing } from './Done';
import { LINE_UP, useLineUp } from './LineUp';
import { startGame, useGame } from './session';

const CHOICES = { ...LINE_UP, hints: true };
export const CricketSetup = () => <LastSetup modeId={cricket.id} defaults={CHOICES}>{(last, save) => <CricketForm last={last} save={save} />}</LastSetup>;

function CricketForm({ last, save }: { last: typeof CHOICES; save(c: typeof CHOICES): Promise<void> }) {
  const repos = useRepos();
  const lineUp = useLineUp(last, { computer: 'Closes and scores with the same advice you get' });
  const [hints, setHints] = useState(last.hints);
  async function start() {
    await save({ ...lineUp.choices, hints });
    await startGame(repos, cricket, { ...lineUp.config(), hints, ...scatterConfig(await repos.settings.load()) });
  }
  return (
    <div className="page setup">
      <h1>Cricket</h1>
      <p className="muted">Close 20 to 15 and the bull with three marks each (double = 2, treble = 3). Extra marks score while an opponent still has the number open.</p>
      <fieldset>
        <legend>Players</legend>
        {lineUp.fields}
        <label className="check"><input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> Show what to aim for (with your scatter)</label>
      </fieldset>
      <button className="primary big" onClick={() => void start()}>Start</button>
    </div>
  );
}

const MARK = ['', '/', '✕', 'Ⓧ'];
/** Why this aim, in a few words: "3 marks to go", "37 behind", "still open". */
function why(s: CricketState, a: CricketAim): string {
  const me = s.players[s.current]!;
  if (a.kind === 'close') {
    const need = 3 - (me.marks[a.number] ?? 0);
    return `${need} mark${need === 1 ? '' : 's'} to go`;
  }
  const behind = Math.max(...s.players.filter((_, i) => i !== s.current).map((p) => p.points)) - me.points;
  return behind > 0 ? `${behind} behind` : 'still open';
}

/** One line, also on a phone: the pad below must not move between two darts. So your own aim takes the suggestion's place. */
function CricketHint({ state, aim, own, botTurn }: { state: CricketState; aim: CricketAim | null; own: OwnAim; botTurn: boolean }) {
  const replaced = own.picking || own.row.own;
  return (
    <div className="plan aim-panel compact cricket-hint">
      {!replaced && (
        <div className="aim-panel-row" role="status" aria-label="Hint">
          {botTurn || !aim ? <span className="muted small">The computer is throwing</span> : (
            <>
              <span className="muted small">{aim.kind === 'close' ? 'Close' : 'Score on'}</span>
              <RouteChips route={[aim.aim]} />
              <span className={`muted small ${own.row.lastOwn ? 'cricket-why' : ''}`}>{why(state, aim)}</span>
            </>
          )}
        </div>
      )}
      {!botTurn && <AimRow {...own.row} inHint />}
    </div>
  );
}

export function CricketScreen({ id }: { id: string }) {
  const { session, state, dispatch, events } = useGame(id, cricket);
  const botTurn = !!state && isCricketBotTurn(state);
  const aim = useMemo(() => {
    const model = state && !isCricketBotTurn(state) ? cricketModel(state.config) : null;
    return model ? cricketAim(state!, model) : null;
  }, [state]);
  const own = useOwnAim(aim?.aim);
  useComputerThrows(botTurn, events.length, () => {
    const hit = state && cricketBotDart(state);
    if (hit) dispatch({ type: 'dart', hit, bot: true });
  });
  if (session === undefined) return <Loading />;
  if (!session || !state) return <Missing />;
  const seat = session.seat ?? 0;
  const hints = !!state.config.hints;
  const undos = undoCount(events);
  const table = (
    <div className="table-wrap">
      <table className="cricket" aria-label="Cricket board">
        <thead><tr><th />{state.players.map((p, i) => <th key={i} className={state.winner === null && i === state.current ? 'on' : ''}>{p.name}</th>)}</tr></thead>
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
  // Until a player has thrown in this visit, show the visit before it: what the computer or the opponent threw.
  const shown = state.visitDarts.length || !state.lastVisit ? { player: state.current, darts: state.visitDarts } : state.lastVisit;
  return (
    <div className="page drill game">
      <div className="drill-bar">
        <span className="muted small">Cricket</span>
        <span className="score-pill">{state.players[state.current]!.name} · dart {Math.min(3, state.visitDarts.length + 1)}</span>
      </div>
      {state.winner !== null ? (
        <>
          {table}
          <Done title={`${state.winner === seat ? 'You win' : `${state.players[state.winner]!.name} wins`}!`} session={session}>
            <p className="muted">Marks per round: {state.players.map((p, i) => `${state.players.length > 1 ? `${p.name} ` : ''}${marksPerRound(state.players[i]!)?.toFixed(2) ?? '–'}`).join(' · ')}</p>
          </Done>
        </>
      ) : (
        <PlayArea input={(
          <DartInput
            disabled={botTurn}
            aim={own.picking}
            {...(own.aim ? { target: own.aim } : {})}
            onDart={(hit, at) => { const dart = own.take(hit, at); if (dart) dispatch({ type: 'dart', ...dart }); }}
            onUndo={undos > 0 && !botTurn ? () => { own.reset(); dispatch(...Array.from({ length: undos }, () => ({ type: 'undo' as const }))); } : undefined}
          />
        )}>
          {table}
          <div className="plan cricket-visit">
            <span className="muted small">{state.players[shown.player]!.name}</span>
            <RouteChips route={shown.darts} size="sm" placeholder="–" />
          </div>
          {hints && <CricketHint state={state} aim={aim} own={own} botTurn={botTurn} />}
        </PlayArea>
      )}
    </div>
  );
}
