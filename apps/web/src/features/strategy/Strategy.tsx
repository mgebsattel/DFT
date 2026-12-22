import { useEffect, useRef, useState } from 'react';
import {
  HEURISTIC_EVALUATORS, PROBABILITY_TIE, personalModel, SKILL_LEVELS, STANDARD_PROFILE, bestRoute, chartAgreement, customProfile, formatRoute,
  gaussianModel, hitRates, label, type EvaluatorId, type StrategyOptions, type StrategyProfile,
} from '@dft/core';
import { MIN_CALIBRATION_DARTS, calibrateSkill, type Calibration } from '@dft/modes';
import { useRepos } from '../../app/repos';
import { Segmented } from '../checkout-trainer/TrainerSetup';
import { MIN_DOUBLE_DARTS } from '@dft/modes';
import { RouteChips } from '../../components/RouteChips';
import { useSettings } from '../../app/profile';

const DOUBLES = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];
const HELP: Record<EvaluatorId, string> = {
  'fewest-darts': 'Finish with fewer darts, so a miss at the double leaves another attempt.',
  'double-quality': 'Finish on a double that still leaves a double after a miss into the single (D16 → D8 → D4).',
  'miss-tolerance': 'A missed set-up dart should still leave a finish.',
  'target-size': 'Prefer big targets: singles over trebles, trebles over the bull.',
  'board-flow': 'Stay in one area of the board between darts.',
  preference: 'Finish on your favourite doubles.',
  'your-doubles': 'Finish on doubles you hit better than your scatter predicts (from your darts).',
};

type Weights = Record<EvaluatorId, number>;
const standard = STANDARD_PROFILE.weights as Weights;

interface Preview { agreement: number; standard: number; changed: number; diffs: { score: number; mine: string[]; std: string[] }[] }

/** Edit the player's strategy profile: favourite doubles and how much each criterion counts. */
const pct = (p: number) => `${Math.round(p * 100)}%`;
function rates(sigma: number) {
  const h = hitRates(gaussianModel(sigma));
  return `T20 ${pct(h.t20)} · D16 ${pct(h.d16)} · Bull ${pct(h.bull)}`;
}

function describeBias(s: { bx: number; by: number }) {
  const parts: string[] = [];
  if (Math.abs(s.by) >= 1) parts.push(`${Math.abs(s.by).toFixed(1)} mm ${s.by < 0 ? 'low' : 'high'}`);
  if (Math.abs(s.bx) >= 1) parts.push(`${Math.abs(s.bx).toFixed(1)} mm ${s.bx < 0 ? 'left' : 'right'}`);
  return parts.length ? parts.join(', ') : 'on the aim point on average';
}

export function Strategy() {
  const [settings, save] = useSettings();
  const { sessions } = useRepos();
  const [engine, setEngine] = useState<'standard' | 'skill'>('standard');
  const [skill, setSkill] = useState<{ source: string; sigma: number }>({ source: 'club', sigma: SKILL_LEVELS.club.sigma });
  const [fit, setFit] = useState<Calibration | null>(null);
  const [weights, setWeights] = useState<Weights>(standard);
  const [favs, setFavs] = useState<number[]>([]);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);

  /** Changes not saved yet: settings that change meanwhile (a refit, another switch) must not reset them. */
  const dirty = useRef(false);
  const skillChanged = useRef(false);
  useEffect(() => {
    if (!settings) return;
    if (!skillChanged.current) setSkill({ source: settings.skillSource, sigma: settings.throwSigma });
    if (dirty.current) return;
    setWeights({ ...standard, ...(settings.strategyWeights as Partial<Weights> | null) });
    setFavs([...settings.favouriteDoubles]);
    setEngine(settings.engine);
  }, [settings]);

  // Calibration: fit the scatter to every dart logged at the board.
  useEffect(() => {
    void sessions.list().then((rows) => setFit(calibrateSkill(rows)));
  }, [sessions]);

  const overrides = Object.fromEntries(
    (Object.keys(standard) as EvaluatorId[]).filter((k) => weights[k] !== standard[k]).map((k) => [k, weights[k]]),
  ) as Partial<Weights>;
  const ratios = settings && settings.useMyDoubles !== false && settings.doubleRatios && Object.keys(settings.doubleRatios).length ? settings.doubleRatios : null;
  const profile: StrategyProfile = customProfile({ name: 'You', weights: overrides, favouriteDoubles: favs, doubleRatios: ratios });
  const opts: StrategyOptions = { profile, ...(engine === 'skill' ? { throwModel: ratios ? personalModel(gaussianModel(skill.sigma), ratios) : gaussianModel(skill.sigma) } : {}) };
  const profileKey = `${JSON.stringify(profile)}|${engine}|${skill.sigma}`;

  // Preview is ~0.3 s of ranking work: wait until the sliders rest.
  useEffect(() => {
    setPreview(null);
    const t = setTimeout(() => {
      const diffs: Preview['diffs'] = [];
      let changed = 0;
      for (let n = 2; n <= 170; n++) {
        const mine = bestRoute(n, 3, opts);
        const std = bestRoute(n, 3);
        if (mine && std && formatRoute(mine) !== formatRoute(std)) {
          changed++;
          if (diffs.length < 10) diffs.push({ score: n, mine: mine.map(label), std: std.map(label) });
        }
      }
      setPreview({ agreement: chartAgreement(opts).rate, standard: chartAgreement().rate, changed, diffs });
    }, 350);
    return () => clearTimeout(t);
  }, [profileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!settings) return <div className="page"><p className="muted">Loading…</p></div>;

  const change = (f: () => void) => { f(); dirty.current = true; setSaved(false); };
  const pickSkill = (s: { source: string; sigma: number }) => change(() => { setSkill(s); skillChanged.current = true; });
  const toggleFav = (d: number) => change(() => setFavs((f) => (f.includes(d) ? f.filter((x) => x !== d) : [...f, d].sort((a, b) => a - b))));

  async function onSave() {
    const ok = await save({
      favouriteDoubles: favs, strategyWeights: Object.keys(overrides).length ? overrides : null,
      engine,
      // Only a level picked here: otherwise the stored scatter may be newer (refitted from your darts).
      ...(skillChanged.current ? {
        throwSigma: skill.sigma, skillSource: skill.source,
        throwSpec: skill.source === 'calibrated' ? fit?.spec ?? settings!.throwSpec : null,
      } : {}),
    });
    if (ok) { dirty.current = false; skillChanged.current = false; }
    setSaved(ok);
  }

  return (
    <div className="page strategy">
      <h1>Your strategy</h1>
      <p className="muted">Recommendations in drills and lookups follow these settings.</p>

      <fieldset>
        <legend>Engine</legend>
        <Segmented
          value={engine}
          options={[['standard', 'Standard: like a checkout chart'], ['skill', 'My skill: highest chance to finish']]}
          onChange={(v) => change(() => setEngine(v as 'standard' | 'skill'))}
        />
        {engine === 'standard' ? (
          <p className="muted small">Routes are ranked by the weights below.</p>
        ) : (
          <>
            <p className="muted small">
              Routes are ranked by how often they check out for a player who scatters like you, counting where misses land and
              re-planning after each dart. When two routes are within {Math.round(PROBABILITY_TIE * 100)}% of each other, the weights below decide.
            </p>
            <div className="segmented levels" role="radiogroup" aria-label="Skill level">
              {Object.values(SKILL_LEVELS).map((l) => (
                <button
                  key={l.id} type="button" role="radio" aria-checked={skill.source === l.id} className={skill.source === l.id ? 'on' : ''}
                  onClick={() => pickSkill({ source: l.id, sigma: l.sigma })}
                >
                  <strong>{l.name}</strong>
                  <span className="muted small">{rates(l.sigma)}</span>
                </button>
              ))}
              <button
                type="button" role="radio" aria-checked={skill.source === 'calibrated'} className={skill.source === 'calibrated' ? 'on' : ''}
                disabled={!fit || fit.darts < MIN_CALIBRATION_DARTS}
                onClick={() => fit && pickSkill({ source: 'calibrated', sigma: fit.sigma })}
              >
                <strong>From my darts</strong>
                <span className="muted small">
                  {!fit ? 'Counting…' : fit.darts < MIN_CALIBRATION_DARTS
                    ? `${fit.darts} darts logged; throw ${MIN_CALIBRATION_DARTS - fit.darts} more at the board`
                    : `${fit.darts} darts · ${rates(fit.sigma)}${fit.spec ? ` · shape and aim bias from ${fit.positioned} board taps` : ''}`}
                </span>
              </button>
            </div>
            <p className="muted small">
              "From my darts" uses the aim stored with each dart (the plan shown, or the aim you set in X01), and refreshes itself as you play.
              {' '}With {MIN_CALIBRATION_DARTS}+ darts tapped on the dartboard it also learns the shape of your scatter and where you miss on average.
              {' '}Scatter: {skill.sigma.toFixed(1)} mm{skill.source === 'calibrated' && fit?.spec ? ` (${fit.spec.sx.toFixed(1)} across × ${fit.spec.sy.toFixed(1)} up/down; you land ${describeBias(fit.spec)})` : ''}.
            </p>
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>Favourite doubles</legend>
        <div className="fav-grid">
          {DOUBLES.map((d) => (
            <button key={d} type="button" className={favs.includes(d) ? 'on' : ''} aria-pressed={favs.includes(d)} onClick={() => toggleFav(d)}>
              {d === 25 ? 'Bull' : `D${d}`}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>What counts how much</legend>
        {HEURISTIC_EVALUATORS.filter((e) => e.id !== 'your-doubles').map((e) => (
          <label key={e.id} className="weight">
            <span className="weight-head">
              <strong>{e.label}</strong>
              <span className="num">{weights[e.id].toFixed(1)}{weights[e.id] !== standard[e.id] && <span className="muted small"> (standard {standard[e.id]})</span>}</span>
            </span>
            <input
              type="range" min={0} max={8} step={0.5} aria-label={e.label} value={weights[e.id]}
              style={{ '--fill': `${(weights[e.id] / 8) * 100}%` } as React.CSSProperties}
              onChange={(ev) => change(() => setWeights((w) => ({ ...w, [e.id]: Number(ev.target.value) })))}
            />
            <span className="muted small">{HELP[e.id]}</span>
          </label>
        ))}
        <button type="button" className="ghost" onClick={() => change(() => setWeights(standard))}>Reset to standard</button>
      </fieldset>

      <YourDoublesInRoutes />

      <section className="explainer" aria-label="Preview">
        <h3>Effect</h3>
        {!preview ? (
          <p className="muted small">Calculating…</p>
        ) : (
          <>
            <p>
              Agrees with the reference chart on <strong>{Math.round(preview.agreement * 100)}%</strong> of finishes
              (standard: {Math.round(preview.standard * 100)}%). {preview.changed > 0 && <>Changes the route for <strong>{preview.changed}</strong> finishes{preview.changed > preview.diffs.length ? ', for example' : ''}:</>}
            </p>
            {preview.diffs.length === 0 ? (
              <p className="muted small">Same routes as standard.</p>
            ) : (
              <ul className="diffs">
                {preview.diffs.map((d) => (
                  <li key={d.score}>
                    <a href={`#/explore/${d.score}`}>{d.score}</a>
                    <RouteChips route={d.mine} size="sm" />
                    <span className="muted small">instead of</span>
                    <RouteChips route={d.std} size="sm" />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <div className="row actions sticky-actions">
        <button className="primary" onClick={() => void onSave()}>Save</button>
        {saved && <span className="muted" role="status">Saved</span>}
      </div>
      <p className="muted small app-version">Version {import.meta.env.VITE_APP_VERSION ?? 'dev'}</p>
    </div>
  );
}

/** Your measured doubles in route advice (phase 15): what was measured, and a switch. */
function YourDoublesInRoutes() {
  const [settings, save] = useSettings();
  if (!settings) return null;
  const on = settings.useMyDoubles !== false;
  const entries = Object.entries(settings.doubleRatios ?? {}).map(([k, r]) => [Number(k), r] as const).sort((a, b) => b[1] - a[1]);
  const name = (n: number) => (n === 25 ? 'Bull' : `D${n}`);
  return (
    <section className="card your-doubles" aria-label="Your doubles in routes">
      <h2>Your doubles in routes</h2>
      <p className="muted small">
        From every dart you aimed at a double: how often you hit it compared with a player of your scatter. Routes lean toward the
        doubles you hit well and away from the ones you miss. Needs {MIN_DOUBLE_DARTS} darts at a double; few darts count only a little.
      </p>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => void save({ useMyDoubles: e.target.checked })} /> Use my measured doubles
      </label>
      {entries.length ? (
        <ul className="ratio-list">
          {entries.map(([n, r]) => (
            <li key={n} className={r >= 1 ? 'good' : 'weak'}>
              <span className="chip">{name(n)}</span>
              <span>{r >= 1 ? `${r.toFixed(2)}× as often as predicted` : `only ${r.toFixed(2)}× as often as predicted`}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No double differs clearly from your scatter yet: routes follow your scatter alone. <a href="#/doubles">Your doubles</a></p>
      )}
    </section>
  );
}

