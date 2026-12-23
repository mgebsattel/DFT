/** Phase 37 – every analysis page and the end of a game start matching practice with one tap. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, DEFAULT_X01_CONFIG, checkoutDrill, scoring, x01 } from '@dft/modes';
import { createMemoryRepositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
const SLOW = { timeout: 8000 };
let n = 0;
const record = (modeId: string, config: unknown, events: unknown[]): SessionRecord =>
  ({ id: `r${n++}`, modeId, config, events, createdAt: Date.now(), updatedAt: Date.now(), finished: true, summary: null }) as SessionRecord;
const at = (aim: string, k: number, hits: number) =>
  record(scoring.id, { aim, rounds: null }, Array.from({ length: k }, (_, i) => ({ type: 'dart', aim, hit: i < hits ? aim : 'Miss' })));
const x01Game = () => record(x01.id, { ...DEFAULT_X01_CONFIG, hints: false, startScore: 501 }, Array.from({ length: 8 }, () => ({ type: 'visit', total: 60 })));

async function open(path: string, rows: SessionRecord[] = [], settings: object = {}) {
  const repos = createMemoryRepositories();
  for (const r of rows) await repos.sessions.save(r);
  await repos.settings.update(settings);
  render(<App repos={repos} />);
  await go(path);
  const user = userEvent.setup();
  const started = async () => {
    await waitFor(async () => expect((await repos.sessions.list()).length).toBe(rows.length + 1), SLOW);
    return (await repos.sessions.list()).find((s) => !rows.some((r) => r.id === s.id))!;
  };
  return { user, started };
}

describe('Phase 37 – practice from the analysis pages', () => {
  it('Your doubles: the weakest together, or any one of them', async () => {
    const { user, started } = await open('doubles', [at('D10', 30, 1), at('D16', 30, 20)]);
    // The weakest as the main button, and every double in the table.
    const d10 = await screen.findAllByRole('button', { name: 'Practise D10' }, SLOW);
    expect(d10).toHaveLength(2);
    expect(d10[0]).toHaveClass('primary');
    await user.click(screen.getByRole('button', { name: 'Practise D16' }));
    expect((await started()).config).toMatchObject({ ring: 'double', targets: [16, 16, 16, 16, 16] });
    expect(await screen.findByLabelText('Target')).toHaveTextContent('D16');
  });

  it('Insights: a suggestion starts its practice', async () => {
    const { user, started } = await open('insights', [at('D10', 60, 1)]);
    const card = await screen.findByRole('region', { name: 'What to practise' }, SLOW);
    await user.click(within(card).getByRole('button', { name: /^Start: Practise D10/ }));
    expect((await started()).modeId).toBe('around-the-clock');
  }, 15000);

  it('Explore: the finish at the board, simulated, or as a duel; with your darts and out rule', async () => {
    const { user, started } = await open('explore/81');
    const card = await screen.findByRole('region', { name: 'Practise it' }, SLOW);
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['At the board', 'Simulated', 'Duel']);
    await user.click(screen.getByRole('radio', { name: 'Master' }));
    await user.click(within(screen.getByRole('region', { name: 'Practise it' })).getByRole('button', { name: 'At the board' }));
    expect((await started()).config).toMatchObject({ outRule: 'master', dartsPerVisit: 3, source: { kind: 'fixed', score: 81 } });
    expect(await screen.findByLabelText('Remaining')).toHaveTextContent('81');
  }, 15000);

  it('Explore: a score without a finish becomes a set-up drill', async () => {
    const { user, started } = await open('explore/200');
    await user.click(within(await screen.findByRole('region', { name: 'Practise it' }, SLOW)).getByRole('button', { name: 'At the board' }));
    expect(await started()).toMatchObject({ modeId: 'setup-drill', config: { scores: [200] } });
  }, 15000);

  it('Where to aim: scoring at the best treble, or the finish shown', async () => {
    const { user, started } = await open('aim', [], { outRule: 'master' });
    expect(await screen.findByRole('button', { name: /^Practise scoring at/ }, SLOW)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Finish' }));
    await user.click(await screen.findByRole('button', { name: 'Practise 40' }, SLOW));
    expect((await started()).config).toMatchObject({ outRule: 'master', source: { score: 40 } });
  }, 15000);

  it.each([
    ['trends', ['Scoring', 'Doubles', 'Finishing']],
    ['compare', ['Scoring', 'Doubles', 'Finishing']],
    ['visits', ['Scoring']],
    ['legs', ['Scoring', 'Doubles']],
    ['curve', ['Warm-up']],
  ])('%s ends with practice picked for you', async (path, items) => {
    await open(path, [x01Game(), at('T20', 30, 3)]);
    const card = await screen.findByRole('region', { name: 'Practise now' }, SLOW);
    expect(within(card).getAllByRole('listitem').map((li) => /^[\w-]+/.exec(li.textContent!)![0])).toEqual(items);
    expect(within(card).getAllByRole('button')).toHaveLength(items.length);
  }, 15000);

  it('Stats: the weakest finishes start as before, and Your doubles and Goals are linked', async () => {
    const s = record(checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, seed: 1, style: 'quiz', rounds: 2, source: { kind: 'fixed', score: 40 } }, Array.from({ length: 2 }, () => ({ type: 'answer', route: ['S1'] })));
    const { user, started } = await open('stats', [s]);
    await user.click(await screen.findByRole('radio', { name: /quiz/i }, SLOW));
    expect(screen.getByRole('link', { name: /^Your doubles/ })).toHaveAttribute('href', '#/doubles');
    expect(screen.getByRole('link', { name: /^Goals/ })).toHaveAttribute('href', '#/goals');
    await user.click(screen.getByRole('button', { name: 'Train weakest finishes' }));
    expect((await started()).config).toMatchObject({ style: 'quiz', outRule: 'double', source: { kind: 'weighted' } });
  }, 15000);

  it('Your board: the target you look at', async () => {
    const s = record(scoring.id, { aim: 'T20', rounds: null }, Array.from({ length: 8 }, () => ({ type: 'dart', aim: 'T20', hit: 'S20', at: { x: 0, y: 115 } })));
    const { user } = await open('board', [s]);
    await user.click(await screen.findByRole('button', { name: 'Show T20' }, SLOW));
    expect(screen.getByRole('button', { name: 'Practise T20' })).toBeInTheDocument();
  });
});

describe('Phase 37 – practice at the end of a session', () => {
  it('drills what you just missed', async () => {
    const s = record(checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, seed: 1, style: 'board', rounds: 2, source: { kind: 'random', min: 60, max: 61, excludeBogeys: true } }, Array.from({ length: 6 }, () => ({ type: 'dart', hit: 'Miss' })));
    const { user, started } = await open(`session/${s.id}`, [s]);
    await user.click(await screen.findByRole('button', { name: /^Practise 6[01]/ }));
    expect(await started()).toMatchObject({ modeId: checkoutDrill.id, finished: false });
    expect(await screen.findByLabelText('Remaining')).toHaveTextContent(/6[01]/);
  });

  it('starts one session only on a double tap', async () => {
    const s = record(x01.id, { ...DEFAULT_X01_CONFIG, hints: false, startScore: 40 }, [...Array.from({ length: 3 }, () => ({ type: 'dart', hit: 'Miss' })), { type: 'dart', hit: 'D20' }]);
    const { user, started } = await open(`game/${s.id}`, [s]);
    await user.dblClick(await screen.findByRole('button', { name: 'Practise 40' }, SLOW));
    expect((await started()).config).toMatchObject({ source: { score: 40 } });
  });
});
