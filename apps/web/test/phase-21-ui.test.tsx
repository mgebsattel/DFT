/** Phase 21 – compare two periods in the app. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG } from '@dft/modes';
import { createMemoryRepositories, type Repositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

const DAY = 86_400_000;
const dart = (hit: string, aim: string) => ({ type: 'dart', hit, aim });

async function seed(repos: Repositories, daysAgo: number, wins: number, id: string) {
  const events = Array.from({ length: 40 }, (_, i) => (i < wins ? [dart('D20', 'D20')] : [dart('Miss', 'D20'), dart('Miss', 'D20'), dart('Miss', 'D20')])).flat();
  const t = Date.now() - daysAgo * DAY;
  await repos.sessions.save({ id, modeId: 'checkout-drill', config: { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: 40, source: { kind: 'fixed', score: 40 } }, events, createdAt: t, updatedAt: t, finished: true, summary: null });
}

describe('Phase 21 – compare two periods', () => {
  it('shows before, after, change and a verdict in words for each measure', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await seed(repos, 40, 4, 'old');
    await seed(repos, 5, 30, 'new');
    await go('trends');
    await user.click(await screen.findByRole('link', { name: /Compare two periods/ }));
    const table = await screen.findByRole('table', { name: 'Compare periods' });
    const row = within(table).getByRole('row', { name: /Checkouts/ });
    expect(row).toHaveTextContent('10%');
    expect(row).toHaveTextContent('75%');
    expect(row).toHaveTextContent(/Better/);
    expect(within(table).getByRole('row', { name: /Scoring average/ })).toHaveTextContent(/Not enough data/);
    // Another pair of periods
    await user.click(screen.getByRole('radio', { name: /Last 7 days/ }));
    expect(within(await screen.findByRole('table', { name: 'Compare periods' })).getByRole('row', { name: /Checkouts/ })).toHaveTextContent(/Not enough data/);
  });
});
