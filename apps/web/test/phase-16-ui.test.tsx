/** Phase 16 – the finish map in the app: open it from Stats, tap a finish or a row, practise it. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, checkoutDrill, type CheckoutDrillConfig } from '@dft/modes';
import { createMemoryRepositories, newSessionId, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function seedBoard(repos: Repositories, score: number, visits: number, checkouts: number) {
  const now = Date.now();
  const events = Array.from({ length: visits }, (_, i) => (i < checkouts ? [{ type: 'dart', hit: `D${score / 2}` }] : [{ type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }])).flat();
  const config = { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: visits, source: { kind: 'fixed', score } };
  await repos.sessions.save({ id: newSessionId(), modeId: checkoutDrill.id, config, events, createdAt: now, updatedAt: now, finished: true, summary: null } as SessionRecord);
}

const latestDrill = async (repos: Repositories) =>
  (await repos.sessions.list()).filter((s) => s.modeId === checkoutDrill.id && !s.finished).sort((a, b) => a.createdAt - b.createdAt).at(-1)!.config as CheckoutDrillConfig;

describe('Phase 16 – finish map in the app', () => {
  it('shows every finish coloured by your checkouts; a finish opens its details and can be practised', async () => {
    const repos = createMemoryRepositories();
    await seedBoard(repos, 40, 20, 2);
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('stats');
    await user.click(await screen.findByRole('link', { name: /Finish map/ }));
    const map = await screen.findByRole('region', { name: 'Finish map' });
    expect(within(map).getAllByRole('button', { name: /^\d+:/ })).toHaveLength(169);
    const cell = within(map).getByRole('button', { name: /^40:/ });
    expect(cell).toHaveAccessibleName(/2 of 20/);
    expect(cell.className).toMatch(/worse/);
    expect(within(map).getByRole('button', { name: /^169:/ })).toBeDisabled();

    await user.click(cell);
    const detail = await screen.findByRole('region', { name: 'Finish 40' });
    expect(detail).toHaveTextContent(/2 of 20/);
    expect(detail).toHaveTextContent(/D20/);
    await user.click(within(detail).getByRole('button', { name: 'Practise 40' }));
    const cfg = await latestDrill(repos);
    expect(cfg.source).toEqual({ kind: 'fixed', score: 40 });
    expect(cfg.style).toBe('board');
  });

  it('a row practises its range, weakest first; the routes layer practises in the quiz', async () => {
    const repos = createMemoryRepositories();
    await seedBoard(repos, 40, 20, 2);
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('finishes');
    const map = await screen.findByRole('region', { name: 'Finish map' });
    await user.click(within(map).getByRole('button', { name: /^Row 40–49/ }));
    const detail = await screen.findByRole('region', { name: 'Finishes 40–49' });
    expect(detail).toHaveTextContent(/2 of 20/);
    await user.click(within(detail).getByRole('button', { name: 'Practise 40–49' }));
    let cfg = await latestDrill(repos);
    expect(cfg.source).toMatchObject({ kind: 'weighted', min: 40, max: 49 });
    expect(cfg.style).toBe('board');

    await go('finishes');
    await user.click(await screen.findByRole('radio', { name: 'Routes' }));
    await user.click(within(await screen.findByRole('region', { name: 'Finish map' })).getByRole('button', { name: /^81:/ }));
    await user.click(within(await screen.findByRole('region', { name: 'Finish 81' })).getByRole('button', { name: 'Practise 81' }));
    cfg = await latestDrill(repos);
    expect(cfg.style).toBe('quiz');
  });
});
