import { usePlan } from '../app/plan';

const BUTTON = { todo: 'Start', started: 'Continue', done: 'Again' } as const;

/** Today's training: four items from your weak spots (home page). */
export function TrainingPlanCard() {
  const { plan, stateOf, start, renew } = usePlan();
  if (!plan) return null;
  const done = plan.items.filter((i) => stateOf(i) === 'done').length;
  const next = plan.items.find((i) => stateOf(i) !== 'done');
  return (
    <section className="card plan-card" aria-label="Today's training">
      <div className="plan-head">
        <h2>Today's training</h2>
        <span className="muted small">{done}/{plan.items.length} done</span>
      </div>
      <ol className="plan-items">
        {plan.items.map((item) => {
          const st = stateOf(item);
          return (
            <li key={item.id} className={`plan-item ${st} ${item === next ? 'next' : ''}`}>
              <span className="plan-check" aria-hidden>{st === 'done' ? '✓' : ''}</span>
              <div className="plan-text">
                <strong>{item.title}</strong> <span className="muted small">· {item.size}</span>
                <span className="muted small plan-why">{item.why}</span>
              </div>
              <button className={item === next ? 'primary' : ''} onClick={() => void start(item)}>{BUTTON[st]}</button>
            </li>
          );
        })}
      </ol>
      <div className="row plan-foot">
        <a href="#/doubles">Your doubles</a>
        <button className="ghost small" onClick={renew}>New plan</button>
      </div>
    </section>
  );
}
