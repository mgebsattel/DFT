import { GOAL_DEFAULTS, GOAL_NAMES, type Goal, type GoalKind } from '@dft/modes';
import { Stepper } from '../../components/Stepper';
import { YourWeek } from '../../components/YourWeek';
import { useGoals } from '../../app/progress';

const KINDS = Object.keys(GOAL_NAMES) as GoalKind[];

/** Target limits per kind; the doubles goal is edited in percent. */
const LIMITS: Record<GoalKind, { min: number; max: number; step: number; unit: string }> = {
  days: { min: 1, max: 7, step: 1, unit: 'days a week' },
  scoring: { min: 20, max: 150, step: 5, unit: 'average or more' },
  doubles: { min: 5, max: 80, step: 5, unit: '% or more' },
};
const toShown = (g: Goal) => (g.kind === 'doubles' ? Math.round(g.target * 100) : g.target);
const fromShown = (kind: GoalKind, v: number) => (kind === 'doubles' ? v / 100 : v);

/** Weekly goals (phase 13): what counts as a good week for you. */
export function Goals() {
  const [goals, save] = useGoals();
  if (!goals) return <div className="page"><p className="muted">Loading…</p></div>;
  const set = (i: number, g: Goal) => void save(goals.map((x, j) => (j === i ? g : x)));
  const unused = KINDS.find((k) => !goals.some((g) => g.kind === k));
  return (
    <div className="page goals-page">
      <h1>Goals</h1>
      <YourWeek goals={goals} link={false} />
      <section aria-label="Weekly goals">
        <h2>Weekly goals</h2>
        <p className="muted small">A week runs Monday to Sunday. A day counts once you play a session that day.</p>
        <ul className="goal-editor">
          {goals.map((g, i) => {
            const l = LIMITS[g.kind];
            return (
              <li key={g.kind}>
                <select aria-label={`Goal ${i + 1}`} value={g.kind} onChange={(e) => {
                  const kind = e.target.value as GoalKind;
                  set(i, { kind, target: GOAL_DEFAULTS[kind] } as Goal);
                }}>
                  {KINDS.map((k) => <option key={k} value={k} disabled={k !== g.kind && goals.some((x) => x.kind === k)}>{GOAL_NAMES[k]}</option>)}
                </select>
                <div className="goal-target">
                  <Stepper label={`${GOAL_NAMES[g.kind]} target`} min={l.min} max={l.max} step={l.step} value={toShown(g)}
                    onChange={(v) => { if (v !== null && v >= l.min && v <= l.max) set(i, { ...g, target: fromShown(g.kind, v) }); }} />
                  <span className="muted small">{l.unit}</span>
                </div>
                <button type="button" className="ghost small" onClick={() => void save(goals.filter((_, j) => j !== i))}>Remove</button>
              </li>
            );
          })}
        </ul>
        {unused && <button type="button" onClick={() => void save([...goals, { kind: unused, target: GOAL_DEFAULTS[unused] } as Goal])}>Add a goal</button>}
        {!goals.length && <p className="muted small">No goals: the home page then shows only your streak.</p>}
      </section>
    </div>
  );
}
