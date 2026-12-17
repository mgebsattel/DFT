import type { Goal, GoalProgress } from '@dft/modes';
import { useWeek } from '../app/progress';

/** Progress bar numbers: percentages for the doubles goal, the plain value otherwise. */
function bar(p: GoalProgress) {
  const pct = p.goal.kind === 'doubles';
  const scale = (v: number) => (pct ? Math.round(v * 100) : Math.round(v * 10) / 10);
  return { now: p.value === null ? 0 : scale(p.value), max: scale(p.target) };
}

/** Your streak and this week's goals (home page). */
export function YourWeek({ goals: edited, link = true }: { goals?: readonly Goal[]; link?: boolean }) {
  const week = useWeek(edited);
  if (!week) return null;
  const { streak: s, goals } = week;
  return (
    <section className="card week-card" aria-label="Your week">
      <div className="week-head">
        <div className="streak">
          <strong aria-label="Streak">{s.current}</strong>
          <span>
            day{s.current === 1 ? '' : 's'} in a row
            <span className="muted small">
              {s.current === 0 ? ' · train today to start one' : !s.trainedToday ? ' · train today to keep it' : ' · trained today'}
              {s.longest > s.current && ` · longest ${s.longest}`}
            </span>
          </span>
        </div>
        {link && <a href="#/goals" className="small">Goals</a>}
      </div>
      <ul className="goals">
        {goals.map((p) => {
          const b = bar(p);
          return (
            <li key={p.goal.kind} className={p.done ? 'done' : ''}>
              <div className="goal-line">
                <span>{p.done ? '✓ ' : ''}{p.label}</span>
                <span className="muted small">{p.detail}</span>
              </div>
              <div className="goal-bar" role="progressbar" aria-label={`${p.label}: ${p.detail}`} aria-valuemin={0} aria-valuemax={b.max} aria-valuenow={b.now}>
                <span style={{ width: `${Math.round(p.fraction * 100)}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
