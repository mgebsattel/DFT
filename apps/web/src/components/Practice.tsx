import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { nextPractice, type PlanItem, type Practice, type StoredSession } from '@dft/modes';
import { makePlan } from '../app/plan';
import { startPractice } from '../app/practice';
import { useSettings } from '../app/profile';
import { useSessions } from '../app/progress';
import { useRepos } from '../app/repos';

/** One tap starts the practice. `children` replaces its title as the text; the title stays the accessible name's basis. */
export function PracticeButton({ practice, primary, className, label, children }: { practice: Practice; primary?: boolean; className?: string; label?: string; children?: ReactNode }) {
  const repos = useRepos();
  const busy = useRef(false); // a double tap must not start two sessions
  const start = () => {
    if (busy.current) return;
    busy.current = true;
    startPractice(repos, practice.start).catch((e: unknown) => { busy.current = false; console.error('Starting the practice failed', e); }); // a failed save: SaveNotice says so and can try again
  };
  return (
    <button type="button" className={[primary ? 'primary' : '', className ?? ''].join(' ').trim()} title={practice.size} {...(label ? { 'aria-label': label } : {})} onClick={start}>
      {children ?? practice.title}
    </button>
  );
}

/** At the end of a session: practise what you just missed. Nothing when there is nothing to practise. */
export function NextPractice({ session }: { session: StoredSession }) {
  const next = useMemo(() => nextPractice(session), [session]);
  return next && <PracticeButton practice={next} />;
}

export type PracticeKind = PlanItem['id'];

/**
 * "Practise now" at the end of an analysis page: the items of the training plan that belong to it, made from your latest
 * sessions (today's plan on Home stays as it is).
 */
export function PracticeCard({ kinds }: { kinds: readonly PracticeKind[] }) {
  const rows = useSessions();
  const [settings] = useSettings();
  const [items, setItems] = useState<readonly PlanItem[] | null>(null);
  useEffect(() => {
    if (!rows || !settings) return;
    let live = true;
    makePlan(rows, settings).then((p) => { if (live) setItems(p.items); }, (e: unknown) => console.error('Picking your practice failed', e));
    return () => { live = false; };
  }, [rows, settings]);
  const shown = kinds.map((k) => items?.find((i) => i.id === k)).filter((i): i is PlanItem => !!i);
  if (!shown.length) return null;
  return (
    <section className="card practice-card" aria-label="Practise now">
      <h2>Practise now</h2>
      <ul className="plan-items">
        {shown.map((item) => (
          <li key={item.id} className="plan-item">
            <div className="plan-text">
              <strong>{item.title}</strong> <span className="muted small">· {item.size}</span>
              <span className="muted small plan-why">{item.why}</span>
            </div>
            <PracticeButton practice={item} label={`Start: ${item.title}`}>Start</PracticeButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
