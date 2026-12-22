import { useEffect, useState } from 'react';
import { canFinish, finishPool, finishableWithin } from '@dft/core';
import { Stepper } from '../../components/Stepper';
import { DEFAULT_DRILL_CONFIG, finishStats, visitsPerFinish, weaknessWeights, type CheckoutDrillConfig, type DrillEvent } from '@dft/modes';
import { useRepos } from '../../app/repos';
import { startDrill } from './start';

/** Range presets per number of visits a finish may take (1 visit, 6 darts, 9 darts). */
const PRESETS: Record<number, [string, number, number][]> = {
  1: [['2–40', 2, 40], ['41–60', 41, 60], ['61–100', 61, 100], ['101–130', 101, 130], ['131–170', 131, 170], ['All', 2, 170]],
  2: [['101–170', 101, 170], ['171–230', 171, 230], ['231–300', 231, 300], ['301–350', 301, 350], ['All', 2, 350]],
  3: [['301–400', 301, 400], ['401–450', 401, 450], ['451–501', 451, 501], ['All', 2, 530]],
};
/** Highest score that can be finished in 1, 2 or 3 visits (double out). */
const MAX_FINISH: Record<number, number> = { 1: 170, 2: 350, 3: 530 };
export const ROUNDS: [string, number | null][] = [['5', 5], ['10', 10], ['20', 20], ['∞', null]];

export function TrainerSetup() {
  const repos = useRepos();
  const { settings } = repos;
  const [cfg, setCfg] = useState<CheckoutDrillConfig>(DEFAULT_DRILL_CONFIG);
  const [specific, setSpecific] = useState(81);
  const [showPlan, setShowPlan] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [personal, setPersonal] = useState(false);
  /** Where the simulated darts' scatter comes from: "your measured scatter" or a level. */
  const [scatter, setScatter] = useState<{ sigma: number; measured: boolean } | null>(null);

  useEffect(() => {
    void settings.load().then((s) => {
      const last = s.lastDrillConfig as CheckoutDrillConfig | null;
      setCfg((c) => ({ ...c, ...(last ?? {}) }));
      setPersonal(s.favouriteDoubles.length > 0 || !!s.strategyWeights);
      if (last?.source.kind === 'fixed') setSpecific(last.source.score);
      setShowPlan(s.showPlan);
      setScatter({ sigma: s.throwSpec ? Math.sqrt(s.throwSpec.sx * s.throwSpec.sy) : s.throwSigma, measured: s.skillSource === 'calibrated' });
      setLoaded(true);
    });
  }, [settings]);

  const set = (patch: Partial<CheckoutDrillConfig>) => setCfg((c) => ({ ...c, ...patch }));
  const range = cfg.source.kind !== 'fixed' ? { kind: 'random' as const, min: cfg.source.min, max: cfg.source.max, excludeBogeys: cfg.source.excludeBogeys } : { kind: 'random' as const, min: 41, max: 100, excludeBogeys: true };
  const isFixed = cfg.source.kind === 'fixed';
  const weakestFirst = cfg.source.kind === 'weighted';
  // Keep the source kind (random or weakest first); only the range changes.
  const setRange = (min: number, max: number) =>
    set({ source: (cfg.source.kind === 'fixed' ? { ...range, min, max } : { ...cfg.source, min, max }) as CheckoutDrillConfig['source'] });

  // 6 and 9 darts (2–3 visits) only at the board: the quiz is about one visit's route.
  const visits = visitsPerFinish(cfg);
  const darts = cfg.dartsPerVisit * visits;
  const final: CheckoutDrillConfig = isFixed ? { ...cfg, source: { kind: 'fixed', score: specific } } : cfg;
  const roundsError = cfg.rounds !== null && (!Number.isInteger(cfg.rounds) || cfg.rounds < 1 || cfg.rounds > 500) ? 'Rounds: 1 to 500.' : null;
  const error = roundsError ?? (isFixed
    ? !(visits > 1 ? finishableWithin(specific, visits, cfg.outRule) : canFinish(specific, cfg.dartsPerVisit, cfg.outRule))
      ? `${specific} has no checkout with ${darts} dart${darts === 1 ? '' : 's'}.`
      : null
    : range.min > range.max
      ? 'The lowest finish is above the highest.'
      : finishPool({ ...range, dartsLeft: cfg.dartsPerVisit, outRule: cfg.outRule, visits }).length === 0
        ? 'No finishes in this range.'
        : null);
  /** Darts to finish: 1–3 = one visit with that many darts; 6 and 9 = two or three visits of three. */
  const setDarts = (v: string) => {
    const n = Number(v);
    const nextVisits = n > 3 ? (n / 3) as 2 | 3 : 1;
    // Move the range to the new presets when the number of visits changes.
    const [, lo, hi] = PRESETS[nextVisits]![0]!;
    const source = !isFixed && nextVisits !== visits
      ? { ...(cfg.source as Exclude<CheckoutDrillConfig['source'], { kind: 'fixed' }>), min: lo, max: hi }
      : cfg.source;
    set({ dartsPerVisit: (n > 3 ? 3 : n) as 1 | 2 | 3, visits: nextVisits, source });
  };

  async function start() {
    let source = final.source;
    if (source.kind === 'weighted') {
      // Freeze current weakness weights into the session so replays draw the same finishes. A quiz is weighted by
      // your quiz answers, a drill at the board by the finishes you threw.
      const rows = await repos.sessions.list({ modeId: 'checkout-drill' });
      const stats = finishStats(rows.map((r) => ({ config: r.config as CheckoutDrillConfig, events: r.events as DrillEvent[] })), { style: final.style === 'quiz' ? 'quiz' : 'board' });
      source = { ...source, weights: weaknessWeights(stats, finishPool({ ...source, dartsLeft: final.dartsPerVisit, outRule: final.outRule })) };
    }
    const s = await settings.load();
    await settings.save({ ...s, showPlan });
    await startDrill(repos, { ...final, source });
  }

  return (
    <div className="page setup">
      <h1>Checkout trainer</h1>
      <p className="muted small">Above 170 or on a bogey number? Try the <a href="#/setup-train">setup trainer</a>.</p>

      <fieldset>
        <legend>Finishes</legend>
        <Segmented
          value={cfg.source.kind}
          options={[['random', 'Random in a range'], ['weighted', 'Weakest first'], ['fixed', 'A specific finish']]}
          onChange={(v) =>
            set({ source: v === 'fixed' ? { kind: 'fixed', score: specific } : v === 'weighted' ? { ...range, kind: 'weighted', weights: {} } : range })
          }
        />
        {isFixed ? (
          <div className="field">
            <span>Finish</span>
            <Stepper label="Specific finish" min={2} max={MAX_FINISH[visits]!} value={specific} onChange={(v) => setSpecific(v ?? NaN)} invalid={!!error} />
          </div>
        ) : (
          <>
            <div className="presets">
              {PRESETS[visits]!.map(([l, lo, hi]) => (
                <button key={l} type="button" className={range.min === lo && range.max === hi ? 'on' : ''} onClick={() => setRange(lo, hi)}>{l}</button>
              ))}
            </div>
            <div className="row">
              <div className="field"><span>From</span>
                <Stepper label="Lowest finish" min={2} max={MAX_FINISH[visits]!} value={range.min} onChange={(v) => setRange(v ?? NaN, range.max)} invalid={!!error && !isFixed} />
              </div>
              <div className="field"><span>To</span>
                <Stepper label="Highest finish" min={2} max={MAX_FINISH[visits]!} value={range.max} onChange={(v) => setRange(range.min, v ?? NaN)} invalid={!!error && !isFixed} />
              </div>
            </div>
            {weakestFirst && <p className="muted small">Finishes you miss most often come up far more often; ones you haven't played yet now and then. See <a href="#/stats">your stats</a>.</p>}
            <label className="check">
              <input type="checkbox" checked={!range.excludeBogeys} onChange={(e) => set({ source: { ...cfg.source, excludeBogeys: !e.target.checked } as CheckoutDrillConfig['source'] })} />
              Include scores without a checkout (bogey numbers)
            </label>
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>How you train</legend>
        <Segmented
          value={cfg.style}
          options={[['quiz', 'Quiz: name the route'], ['board', 'At the board: enter your darts'], ['sim', 'Simulated: aim, your scatter throws']]}
          onChange={(v) => {
            // The quiz is one visit: leaving the board resets 6/9 darts to 3.
            if (v === 'quiz' && visits > 1) setDarts('3');
            set({ style: v as CheckoutDrillConfig['style'] });
          }}
        />
        {cfg.style === 'sim' && (
          <p className="muted small">
            You choose where to aim; the dart lands where your scatter would put it
            ({scatter ? `${scatter.measured ? 'your measured' : 'level'} scatter, about ${Math.round(scatter.sigma)} mm` : 'your scatter'}). After a miss, pick the
            best way on. Each aim is rated against the best one. These darts don't count in your stats.
            {scatter && !scatter.measured && <> Throw some darts with board input and it uses your own scatter.</>}
          </p>
        )}
        {cfg.style === 'board' && (
          <label className="check">
            <input type="checkbox" checked={showPlan} onChange={(e) => setShowPlan(e.target.checked)} /> Show the plan while throwing
          </label>
        )}
      </fieldset>

      <fieldset>
        <legend>Rules</legend>
        <div className="row wrap">
          <label className="field"><span>Darts to finish</span>
            <Segmented
              value={String(darts)}
              options={cfg.style !== 'quiz' ? [['1', '1'], ['2', '2'], ['3', '3'], ['6', '6'], ['9', '9']] : [['1', '1'], ['2', '2'], ['3', '3']]}
              onChange={setDarts}
            />
          </label>
          <label className="field"><span>Out</span>
            <Segmented value={cfg.outRule} options={[['double', 'Double'], ['master', 'Master']]} onChange={(v) => set({ outRule: v as CheckoutDrillConfig['outRule'] })} />
          </label>
          <RoundsField value={cfg.rounds} onChange={(rounds) => set({ rounds })} />
        </div>
        {cfg.style === 'quiz' && <p className="muted small">6 and 9 darts: choose "At the board" or "Simulated". The quiz asks for one visit's route.</p>}
        {visits > 1 && (
          <p className="muted small">
            Up to {visits} visits of 3 darts: after a visit without checkout you go on from what is left, after a bust from where that visit started.
          </p>
        )}
      </fieldset>

      <p className="muted small strategy-note">
        {cfg.style === 'sim'
          ? <>Aims are rated by your chance of finishing with your scatter. </>
          : <>Routes follow {personal ? 'your strategy' : 'the standard strategy'}. </>}
        <a href="#/strategy">Change</a>
      </p>

      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary big" disabled={!!error || !loaded} onClick={() => void start()}>Start</button>
    </div>
  );
}

export function Segmented({ value, options, onChange }: { value: string; options: [string, string][]; onChange(v: string): void }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** Rounds: presets plus a number of your own (empty = open-ended). */
export function RoundsField({ value, onChange, label = 'Rounds' }: { value: number | null; onChange(v: number | null): void; label?: string }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="row rounds-field">
        <Segmented value={String(value)} options={ROUNDS.map(([l, n]) => [String(n), l])} onChange={(v) => onChange(v === 'null' ? null : Number(v))} />
        <Stepper
          label={`Number of ${label.toLowerCase()}`} min={1} max={500} placeholder="∞" allowEmpty emptyStart={10}
          value={value} onChange={(v) => onChange(v === null ? null : Math.floor(v))}
        />
      </div>
    </div>
  );
}
