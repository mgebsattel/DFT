import { useState } from 'react';
import { MIN_DOUBLE_DARTS, bobs27, practiseTargets } from '@dft/modes';
import { PracticeButton } from '../../components/Practice';
import { useDoubles } from '../../app/plan';
import { useSettings } from '../../app/profile';
import { navigate } from '../../app/router';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (d: string) => (d === 'Bull' ? 25 : Number(d.slice(1)));

/** Your doubles (phase 11): every dart at a double, from every mode. */
export function Doubles() {
  const r = useDoubles();
  const [settings, save] = useSettings();
  const [saved, setSaved] = useState(false);
  if (!r || !settings) return <div className="page"><p className="muted">Loading…</p></div>;
  const best = r.safest.slice(0, 2);
  const fav = best.map(num);
  const already = fav.length > 0 && fav.length === settings.favouriteDoubles.length && fav.every((d) => settings.favouriteDoubles.includes(d));
  const weak = practiseTargets(r.weakest.slice(0, 2));
  const plural = best.length > 1 ? 's' : '';
  return (
    <div className="page doubles-page">
      <section aria-label="Your doubles">
        <h1>Your doubles</h1>
        {r.darts === 0 ? (
          <div className="empty">
            <p className="muted">No darts at doubles yet. Bob's 27, the checkout trainer at the board, 121 and X01 all count.</p>
            <button className="primary" onClick={() => navigate('play/bobs-27')}>Play Bob's 27</button>
          </div>
        ) : (
          <>
            <p className="muted">
              {r.darts} darts at doubles, {pct(r.rate ?? 0)} in.{' '}
              {best.length ? <>Safest: <strong>{best.join(', ')}</strong>.</> : `A double is ranked after ${MIN_DOUBLE_DARTS} darts at it.`}
              {r.weakest.length > 0 && <> Weakest: {r.weakest.slice(0, 2).join(', ')}.</>}
            </p>
            {best.length > 0 && (
              <div className="row doubles-fav">
                <button disabled={already} onClick={() => void save({ favouriteDoubles: fav }).then(setSaved)}>
                  {already ? `${best.join(' and ')}: your favourite double${plural}` : `Make ${best.join(' and ')} my favourite double${plural}`}
                </button>
                {saved && <span className="muted small" role="status">Saved: routes now prefer {best.length > 1 ? 'them' : 'it'}.</span>}
              </div>
            )}
            <div className="row doubles-fav">
              {weak && <PracticeButton primary practice={weak} />}
              <PracticeButton practice={{ title: "Play Bob's 27", size: '21 doubles', start: { modeId: 'bobs-27', config: bobs27.defaultConfig } }} />
            </div>
            <p className="muted small">Tap a double to practise it.</p>
            <div className="table-wrap">
              <table className="doubles-table">
                <thead>
                  <tr>
                    <th scope="col">Double</th><th scope="col">Darts</th><th scope="col">In</th><th scope="col"><abbr title="Expected">Exp.</abbr></th>
                    <th scope="col" title="Misses into the single">Single</th><th scope="col" title="Misses off the board">Off</th>
                    <th scope="col" title="Misses into a neighbouring number">Next</th><th scope="col"><span className="sr-only">Verdict</span></th>
                  </tr>
                </thead>
                <tbody>
                  {r.doubles.map((d) => {
                    const misses = d.darts - d.hits;
                    const share = (n: number) => (misses ? pct(n / misses) : '–');
                    return (
                      <tr key={d.double} className={d.verdict === 'worse' ? 'worse' : d.verdict === 'better' ? 'better' : ''}>
                        <th scope="row"><PracticeButton className="link" practice={practiseTargets([d.double])!} label={`Practise ${d.double}`}>{d.double}</PracticeButton></th>
                        <td>{d.darts}</td>
                        <td>{pct(d.rate)}</td>
                        <td className="muted">{pct(d.expected)}</td>
                        <td>{share(d.inside)}</td>
                        <td>{share(d.outside)}</td>
                        <td>{share(d.beside)}</td>
                        <td className="muted small">{d.verdict === 'as expected' ? '' : d.verdict}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              Expected: what a player with your scatter hits. Single, Off and Next are shares of your misses: into the single, off the board,
              into a neighbouring number (rounds entered as a hit count have no position). Mostly off the board? Aim a touch further in.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
