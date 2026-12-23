import { useEffect, useRef, useState } from 'react';
import { bestRoute, label } from '@dft/core';
import {
  mapPracticeWeights, mapRange, type FinishCell, type MapRange, type MapVerdict, type QuizVerdict,
} from '@dft/modes';
import { useRepos } from '../../app/repos';
import { optionsFromSettings, useSettings } from '../../app/profile';
import { runAnalysis } from '../../app/analysis';
import { insightSessions } from '../insights/run';
import { useSessions } from '../../app/progress';
import { RouteChips } from '../../components/RouteChips';
import { Segmented } from '../checkout-trainer/TrainerSetup';
import { startPractice } from '../../app/practice';

type Layer = 'board' | 'quiz';
type Selection = { kind: 'score'; score: number } | { kind: 'row'; from: number; to: number } | null;

const pct = (p: number) => `${Math.round(p * 100)}%`;
const ROWS = Array.from({ length: 17 }, (_, r) => r * 10); // 0, 10, … 160 (170 sits in the last row)

const BOARD_TEXT: Record<MapVerdict, string> = {
  better: 'better than your scatter predicts',
  expected: 'about what your scatter predicts',
  worse: 'worse than your scatter predicts',
  few: 'too few visits to tell',
  none: 'not played at the board',
  'no-finish': 'no 3-dart finish',
};
const QUIZ_TEXT: Record<QuizVerdict, string> = { good: 'you know the route', ok: 'route half known', weak: 'route often wrong', none: 'not in the quiz yet' };

function cellName(c: FinishCell, layer: Layer): string {
  if (!c.finishable) return `${c.score}: no 3-dart finish`;
  if (layer === 'quiz') return c.quiz.attempts ? `${c.score}: ${fmt(c.quiz.credit)} of ${c.quiz.attempts} routes right, ${QUIZ_TEXT[c.quizVerdict]}` : `${c.score}: ${QUIZ_TEXT.none}`;
  return c.board.visits ? `${c.score}: ${c.board.checkouts} of ${c.board.visits} checked out, ${BOARD_TEXT[c.verdict]}` : `${c.score}: ${BOARD_TEXT.none}`;
}
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Every finish 2–170: how often you check it out against your scatter (or how well you know the route); tap to practise. */
export function FinishMap() {
  const [settings] = useSettings();
  const sessions = useSessions();
  const repos = useRepos();
  const [layer, setLayer] = useState<Layer>('board');
  const [sel, setSel] = useState<Selection>(null);
  const detail = useRef<HTMLDivElement>(null);
  // On a phone the details sit below the grid: bring them into view.
  useEffect(() => { if (sel) detail.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }); }, [sel]);
  // Replays every session and solves every finish: in a worker. The old map stays up while a new one is worked out.
  const [cells, setCells] = useState<FinishCell[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const sigma = settings?.throwSigma, spec = settings?.throwSpec ?? null;
  useEffect(() => {
    if (sigma === undefined || !sessions) return;
    let live = true;
    runAnalysis('finishMap', { sessions: insightSessions(sessions), sigma, spec })
      .then((c) => { if (live) setCells(c); }, (e: Error) => { if (live) setError(e); });
    return () => { live = false; };
  }, [sigma, JSON.stringify(spec), sessions]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) throw error; // shown by the page's ErrorBoundary

  if (!cells || !settings) return <div className="page"><p className="muted">Loading…</p></div>;
  const at = (n: number) => cells[n - 2];
  const played = cells.filter((c) => (layer === 'board' ? c.board.visits : c.quiz.attempts) > 0);
  const count = (v: string) => cells.filter((c) => (layer === 'board' ? c.verdict : c.quizVerdict) === v).length;

  async function practise(from: number, to: number) {
    const source = from === to
      ? { kind: 'fixed' as const, score: from }
      : { kind: 'weighted' as const, min: from, max: to, excludeBogeys: true, weights: mapPracticeWeights(cells!, from, to, layer) };
    // Double out, like the map: otherwise the practice wouldn't count here.
    await startPractice(repos, { modeId: 'checkout-drill', config: { source, style: layer, dartsPerVisit: 3, rounds: 10, outRule: 'double' } });
  }

  return (
    <div className="page finish-map-page">
      <h1>Finish map</h1>
      <p className="muted">
        Every finish from 2 to 170.{' '}
        {layer === 'board'
          ? <>Colour: your checkouts in one visit (trainer at the board, X01, 121, duels) against a player who scatters like you ({Math.round(settings.throwSigma)} mm). Only clear differences are coloured.</>
          : <>Colour: how well you know the route in the quiz.</>}
      </p>
      <Segmented value={layer} options={[['board', 'At the board'], ['quiz', 'Routes']]} onChange={(v) => setLayer(v as Layer)} />

      <p className="small fm-summary">
        {played.length
          ? layer === 'board'
            ? <>{played.length} finishes played · <span className="fm-key worse" /> {count('worse')} worse · <span className="fm-key better" /> {count('better')} better · <span className="fm-key expected" /> {count('expected')} as predicted</>
            : <>{played.length} finishes in the quiz · <span className="fm-key weak" /> {count('weak')} often wrong · <span className="fm-key ok" /> {count('ok')} half known · <span className="fm-key good" /> {count('good')} known</>
          : <span className="muted">Nothing played yet in this view: tap a finish or a row to practise it.</span>}
      </p>

      <div className="split wide-first">
      <section className="fm-grid" aria-label="Finish map">
        {ROWS.map((r) => {
          const from = Math.max(2, r), to = r === 160 ? 170 : r + 9;
          const rowSel = sel?.kind === 'row' && sel.from === from;
          return (
            <div className="fm-row" key={r}>
              <button type="button" className={`fm-head ${rowSel ? 'sel' : ''}`} aria-label={`Row ${from}–${to}`} onClick={() => setSel({ kind: 'row', from, to })}>
                {r === 0 ? '2–9' : `${r}s`}
              </button>
              {Array.from({ length: r === 160 ? 11 : 10 }, (_, i) => r + i).map((n) => {
                if (n < 2) return <span key={n} className="fm-cell blank" aria-hidden />;
                const c = at(n)!;
                const cls = !c.finishable ? 'no-finish' : layer === 'board' ? c.verdict : `q-${c.quizVerdict}`;
                const isSel = sel?.kind === 'score' && sel.score === n;
                return (
                  <button
                    key={n} type="button" disabled={!c.finishable}
                    className={`fm-cell ${cls} ${isSel ? 'sel' : ''}`}
                    aria-label={cellName(c, layer)} title={cellName(c, layer)}
                    onClick={() => setSel({ kind: 'score', score: n })}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          );
        })}
      </section>

      <div ref={detail} className="stay">
      {!sel && <p className="muted wide-only">Tap a finish or a row to see your numbers and practise it.</p>}
      {sel?.kind === 'score' && <ScoreDetail cell={at(sel.score)!} layer={layer} route={bestRoute(sel.score, 3, optionsFromSettings(settings))?.map(label) ?? null} onPractise={() => void practise(sel.score, sel.score)} />}
      {sel?.kind === 'row' && <RowDetail range={mapRange(cells, sel.from, sel.to)} layer={layer} onPractise={() => void practise(sel.from, sel.to)} />}
      </div>
      </div>
    </div>
  );
}

function ScoreDetail({ cell: c, layer, route, onPractise }: { cell: FinishCell; layer: Layer; route: string[] | null; onPractise: () => void }) {
  const sources = [['the trainer', c.board.trainer], ['X01', c.board.x01], ['121', c.board.ladder], ['duels', c.board.duel]].filter(([, n]) => n).map(([k, n]) => `${n} in ${k}`).join(', ');
  return (
    <section className="card fm-detail" aria-label={`Finish ${c.score}`}>
      <div className="fm-detail-head">
        <strong className="fm-big">{c.score}</strong>
        {route && <RouteChips route={route} />}
      </div>
      <p>
        <strong>At the board:</strong>{' '}
        {c.board.visits
          ? <>{c.board.checkouts} of {c.board.visits} visits checked out ({pct(c.board.checkouts / c.board.visits)}; {sources}).</>
          : <>not played yet.</>}{' '}
        A player with your scatter checks it out {pct(c.expected ?? 0)} of visits{c.board.visits >= 3 ? <>: <span className={`fm-verdict ${c.verdict}`}>{BOARD_TEXT[c.verdict]}</span></> : null}.
      </p>
      <p>
        <strong>Routes in the quiz:</strong>{' '}
        {c.quiz.attempts ? <>{fmt(c.quiz.credit)} of {c.quiz.attempts} right ({QUIZ_TEXT[c.quizVerdict]}).</> : <>not practised yet.</>}
      </p>
      <div className="row-actions">
        <button className="primary" type="button" onClick={onPractise}>Practise {c.score}</button>
        <a href={`#/explore/${c.score}`}>Explore {c.score}</a>
      </div>
      <p className="muted small">Practise: 10 rounds {layer === 'board' ? 'at the board' : 'in the quiz'}.</p>
    </section>
  );
}

function RowDetail({ range: r, layer, onPractise }: { range: MapRange; layer: Layer; onPractise: () => void }) {
  const name = r.from === r.to ? String(r.from) : `${r.from}–${r.to}`;
  return (
    <section className="card fm-detail" aria-label={`Finishes ${name}`}>
      <h2>Finishes {name}</h2>
      <p>
        <strong>At the board:</strong>{' '}
        {r.visits
          ? <>{r.checkouts} of {r.visits} visits checked out ({pct(r.checkouts / r.visits)}); a player with your scatter would check out about {fmt(Math.round(r.expected * 10) / 10)}{r.visits >= 3 ? <>: <span className={`fm-verdict ${r.verdict}`}>{BOARD_TEXT[r.verdict]}</span></> : null}.</>
          : <>not played yet.</>}
      </p>
      <p><strong>Routes in the quiz:</strong> {r.quiz.attempts ? <>{fmt(r.quiz.credit)} of {r.quiz.attempts} right.</> : <>not practised yet.</>}</p>
      <div className="row-actions">
        <button className="primary" type="button" onClick={onPractise}>Practise {name}</button>
      </div>
      <p className="muted small">Practise: 10 rounds {layer === 'board' ? 'at the board' : 'in the quiz'}, the finishes you do worst at most often.</p>
    </section>
  );
}
