import { useMemo, useState } from 'react';
import { adviseSetup, canFinish, explain, type OutRule } from '@dft/core';
import { LeaveTable } from '../../components/LeaveTable';
import { RouteExplainer } from '../../components/RouteExplainer';
import { SetupAdvicePanel } from '../../components/SetupAdvicePanel';
import { useStrategyOptions } from '../../app/profile';
import { Segmented } from '../checkout-trainer/TrainerSetup';
import { DecisionTree } from './DecisionTree';
import { practiseDuel, practiseFinishes, practiseSetups, type Practice } from '@dft/modes';
import { PracticeButton } from '../../components/Practice';
import { Stepper } from '../../components/Stepper';

/** Look up any finish: the recommended route and the full reasoning. */
export function Explore({ initialScore }: { initialScore?: number }) {
  const [score, setScore] = useState(initialScore && initialScore >= 2 && initialScore <= 501 ? initialScore : 81);
  const [darts, setDarts] = useState(3);
  const [outRule, setOutRule] = useState<OutRule>('double');
  const opts = useStrategyOptions(outRule);
  const valid = Number.isInteger(score) && score >= 2 && score <= 501;
  const profileKey = `${JSON.stringify(opts.profile)}|${opts.throwModel?.id ?? ""}`;
  const finishable = valid && canFinish(score, darts, outRule);
  const e = useMemo(() => (finishable ? explain(score, darts, opts, 6) : null), [score, darts, outRule, finishable, profileKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const setup = useMemo(() => (valid && !finishable ? adviseSetup(score, darts, opts) : null), [score, darts, outRule, valid, finishable, profileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page explore">
      <h1>Look up a finish</h1>
      {opts.profile?.id !== 'standard' && <p className="muted small">Using <a href="#/strategy">your strategy</a>.</p>}
      <div className="explore-controls">
        <div className="field grow">
          <span>Score</span>
          <Stepper label="Score to look up" lessLabel="One less" moreLabel="One more" min={2} max={501} value={score} onChange={(v) => setScore(v ?? NaN)} invalid={!valid} />
          <input
            type="range" min={2} max={300} value={valid ? Math.min(score, 300) : 81} aria-hidden tabIndex={-1}
            style={{ '--fill': `${(((valid ? Math.min(score, 300) : 81) - 2) / 298) * 100}%` } as React.CSSProperties}
            onChange={(ev) => setScore(Number(ev.target.value))}
          />
        </div>
        <label className="field"><span>Darts in hand</span>
          <Segmented value={String(darts)} options={[['1', '1'], ['2', '2'], ['3', '3']]} onChange={(v) => setDarts(Number(v))} />
        </label>
        <label className="field"><span>Out</span>
          <Segmented value={outRule} options={[['double', 'Double'], ['master', 'Master']]} onChange={(v) => setOutRule(v as OutRule)} />
        </label>
      </div>
      {e ? (
        <div className="split">
          <div><RouteExplainer explanation={e} alternatives={6} /></div>
          <div><DecisionTree score={score} darts={darts} opts={opts} explanation={e} /></div>
        </div>
      ) : setup ? (
        <>
          <p className="muted small">{score > 170 ? `${score} is out of reach this visit` : `${score} has no finish with ${darts} dart${darts === 1 ? '' : 's'}`}: here's how to set one up.</p>
          <SetupAdvicePanel advice={setup} />
        </>
      ) : (
        <p className="error">Enter a score from 2 to 501.</p>
      )}
      {valid && <PractiseIt score={score} darts={darts as 1 | 2 | 3} outRule={outRule} finishable={finishable} />}
      <LeaveTable options={opts} />
    </div>
  );
}

/** The score you looked up as practice: a finish at the board, simulated or as a duel; without a finish, setting one up. */
function PractiseIt({ score, darts, outRule, finishable }: { score: number; darts: 1 | 2 | 3; outRule: OutRule; finishable: boolean }) {
  const ways: [string, Practice | null][] = finishable
    ? [
        ['At the board', practiseFinishes([score], { darts, outRule })],
        ['Simulated', practiseFinishes([score], { darts, outRule, style: 'sim' })],
        ['Duel', darts === 3 ? practiseDuel(score, score, outRule) : null],
      ]
    : darts === 3 ? [['At the board', practiseSetups([score], { outRule })]] : [];
  const shown = ways.filter((w): w is [string, Practice] => !!w[1]);
  if (!shown.length) return null;
  return (
    <section className="card" aria-label="Practise it">
      <h2>{finishable ? `Practise ${score}` : `Practise setting up from ${score}`}</h2>
      <div className="row">{shown.map(([name, p]) => <PracticeButton key={name} practice={p}>{name}</PracticeButton>)}</div>
    </section>
  );
}
