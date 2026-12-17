import { label, type SetupAdvice } from '@dft/core';
import { RouteChips } from './RouteChips';

const pts = (v: number) => Math.round(Math.min(v, 1) * 100);

/** Set-up advice: the plan, what it leaves, why, and what each dart does if it hits or misses. */
export function SetupAdvicePanel({ advice: a }: { advice: SetupAdvice }) {
  return (
    <section className="explainer" aria-label="Setup advice">
      <div className="explainer-head">
        <div>
          <div className="eyebrow">Set up from {a.start} · {a.dartsLeft} dart{a.dartsLeft === 1 ? '' : 's'}</div>
          <RouteChips route={a.aims.map(label)} size="lg" />
        </div>
        <div className="leave-box">
          <div className="muted small">{a.leave === 0 ? 'Checks out' : 'Leaves'}</div>
          {a.leave > 0 && <div className="leave-score">{a.leave}</div>}
          {a.leaveRoute && <RouteChips route={a.leaveRoute.map(label)} size="sm" />}
        </div>
      </div>

      <div className="reasons">
        <ul>{a.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
      </div>

      <h3>Dart by dart</h3>
      <div className="table-wrap">
        <table className="compare">
          <thead>
            <tr><th>On</th><th>Aim</th><th>Hit</th><th>Usual miss</th><th>Alternative</th></tr>
          </thead>
          <tbody>
            {a.steps.map((s, i) => (
              <tr key={i} className={i === 0 ? 'best' : ''}>
                <td className="num">{s.remaining}</td>
                <td><RouteChips route={[label(s.aim)]} size="sm" /></td>
                <td className="num">{s.ifHit === 0 ? 'out' : s.ifHit}</td>
                <td>{s.ifMiss ? <>{label(s.ifMiss.segment)} → {s.ifMiss.bust ? 'bust' : s.ifMiss.remaining}</> : '–'}</td>
                <td>
                  {s.runnerUp ? (
                    <>
                      {label(s.runnerUp.aim)}{' '}
                      <span className="muted small">{s.closeCall ? '(about the same)' : `(${pts(s.runnerUp.value)} vs ${pts(s.value)})`}</span>
                    </>
                  ) : '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Numbers are the expected quality of what you leave (0–100), counting typical misses and re-planning after each dart.
      </p>
    </section>
  );
}
