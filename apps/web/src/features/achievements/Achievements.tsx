/** Achievements (phase 41): a block of counters on Stats, and the page with every one of them. */
import { useMemo, useState } from 'react';
import { achievements, type Achievements as Counters } from '@dft/modes';
import { useSessions } from '../../app/progress';
import { Segmented } from '../checkout-trainer/TrainerSetup';

const times = (n: number) => `${n}×`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sum = (rows: readonly { readonly count: number }[]) => rows.reduce((n, r) => n + r.count, 0);
const found = (rows: readonly { readonly count: number }[]) => rows.filter((r) => r.count > 0).length;

function Tiles({ a }: { a: Counters }) {
  return (
    <div className="stats">
      <div><strong>{found(a.combos)}/{a.combos.length}</strong><span>treble and bull combinations ({times(sum(a.combos))})</span></div>
      <div><strong>{a.highTotal}</strong><span>high finishes{a.highest !== null && `, best ${a.highest}`}</span></div>
      <div><strong>{sum(a.legs)}</strong><span>9–18 darters{a.bestLeg !== null && `, best ${a.bestLeg}`}</span></div>
      <div><strong>{a.doublesTotal}</strong><span>double/double finishes</span></div>
    </div>
  );
}

/** The block on Stats. */
export function AchievementsBlock() {
  const sessions = useSessions();
  const a = useMemo(() => (sessions ? achievements(sessions) : null), [sessions]);
  if (!a) return null;
  return (
    <section aria-label="Achievements" className="dashboard">
      <h2>Achievements</h2>
      <Tiles a={a} />
      <p className="small"><a href="#/achievements">See them all →</a></p>
    </section>
  );
}

function Cell({ name, sub, count }: { name: string; sub?: string; count: number }) {
  return (
    <li className={`badge ${count ? 'got' : ''}`} aria-label={`${name}: ${count ? times(count) : 'not yet'}`}>
      <span className="badge-name">{name}</span>
      {sub && <span className="badge-sub">{sub}</span>}
      <strong>{count ? times(count) : '–'}</strong>
    </li>
  );
}

export function Achievements() {
  const sessions = useSessions();
  const [only, setOnly] = useState<'all' | 'x01'>('all');
  const a = useMemo(() => (sessions ? achievements(sessions, only === 'x01' ? { only } : {}) : null), [sessions, only]);
  if (!a) return <div className="page"><p className="muted">Loading…</p></div>;
  return (
    <div className="page achievements-page">
      <h1>Achievements</h1>
      <p className="muted">Counted from every dart you threw at the board. Simulated darts don't count.</p>
      <div className="trend-filters">
        <Segmented value={only} options={[['all', 'All games and practice'], ['x01', 'Only X01']]} onChange={(v) => setOnly(v as 'all' | 'x01')} />
      </div>
      <Tiles a={a} />

      <section aria-label="Combinations" className="dashboard">
        <h2>Treble and bull combinations</h2>
        <p className="muted small">Three darts from T20, T19, T18, T17, T16 and the inner bull, in any order: {found(a.combos)} of {a.combos.length}, {times(sum(a.combos))} in all.</p>
        <ul className="badges">{a.combos.map((c) => <Cell key={c.darts.join()} name={c.darts.join(' ')} sub={`${c.points}`} count={c.count} />)}</ul>
      </section>

      <section aria-label="High finishes" className="dashboard">
        <h2>High finishes</h2>
        <p className="muted small">Checkouts of 100 and more: {a.highTotal} in all, {found(a.high)} of {a.high.length} different ones.</p>
        <ul className="badges narrow">{a.high.map((h) => <Cell key={h.score} name={String(h.score)} count={h.count} />)}</ul>
      </section>

      <section aria-label="9 to 18 darters" className="dashboard">
        <h2>9–18 darters</h2>
        <p className="muted small">Legs of 501 with double out that you won.</p>
        <ul className="badges narrow">{a.legs.map((l) => <Cell key={l.darts} name={`${l.darts} darts`} count={l.count} />)}</ul>
      </section>

      <section aria-label="Double/double finishes" className="dashboard">
        <h2>Double/double finishes</h2>
        <p className="muted small">Checkouts whose last two darts were both doubles. The bull counts as a double.</p>
        {a.doubles.length === 0
          ? <p className="muted small">None yet. 80 with D20 D20 is a good one to try.</p>
          : <ul className="badges">{a.doubles.map((d) => <Cell key={d.darts.join()} name={d.darts.join(' ')} count={d.count} />)}</ul>}
      </section>

      {a.totals > 0 && (
        <p className="muted small">
          {plural(a.totals, 'visit')} entered as a total: the single darts aren't known, so combinations and double/double finishes among them are missing. Totals that only one set of darts makes, such as 180, do count.
        </p>
      )}
    </div>
  );
}
