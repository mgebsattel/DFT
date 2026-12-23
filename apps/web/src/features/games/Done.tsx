/** The end of a game, and the pages while it loads or when it is gone. */
import { Again } from '../../components/Again';
import { NewBests } from '../../components/NewBests';
import { NextPractice } from '../../components/Practice';
import { SessionThrows } from '../../components/ThrowReport';
import { navigate } from '../../app/router';

export function Missing() {
  return <div className="page"><p>This game doesn't exist anymore.</p><button onClick={() => navigate('')}>Home</button></div>;
}
export function Loading() {
  return <div className="page"><p className="muted">Loading…</p></div>;
}

export function Done({ title, children, session, extra }: { title: string; children?: React.ReactNode; extra?: React.ReactNode; session: { id: string; createdAt: number; modeId: string; config: unknown; events: readonly unknown[]; seat?: number } }) {
  return (
    <>
      <section className="summary">
        <h2>{title}</h2>
        <NewBests session={session} />
        {children}
        <div className="row actions">
          <Again session={session} />
          <NextPractice session={session} />
          <button onClick={() => navigate('stats')}>Stats</button>
        </div>
      </section>
      {extra}
      <SessionThrows session={session} />
    </>
  );
}
