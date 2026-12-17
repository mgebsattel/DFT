/** Phase 17 – trend charts in the app: one chart per measure, your goal drawn in, a week to tap, a table view. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { scoring } from '@dft/modes';
import { DEFAULT_SETTINGS, createMemoryRepositories, newSessionId, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function seedScoring(repos: Repositories, visits: number) {
  const now = Date.now();
  const events = Array.from({ length: visits * 3 }, () => ({ type: 'dart', hit: 'S20', aim: 'T20' }));
  await repos.sessions.save({ id: newSessionId(), modeId: scoring.id, config: { aim: 'T20', rounds: null }, events, createdAt: now, updatedAt: now, finished: true, summary: null } as SessionRecord);
}

describe('Phase 17 – trends in the app', () => {
  it('opens from Stats with a chart per measure and your goal drawn in', async () => {
    const repos = createMemoryRepositories();
    await repos.settings.save({ ...DEFAULT_SETTINGS, goals: [{ kind: 'scoring', target: 55 }] });
    await seedScoring(repos, 10);
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('stats');
    await user.click(await screen.findByRole('link', { name: /Trends/ }));
    const page = await screen.findByRole('region', { name: 'Trends' });
    for (const name of ['Training days', 'Scoring average', 'Doubles hit rate', 'Checkout rate', '121 ladder high']) {
      expect(within(page).getByRole('img', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    }
    const chart = within(page).getByRole('img', { name: /^Scoring average/ });
    expect(chart).toHaveAccessibleName(/60/);
    expect(within(page).getByText('Goal 55')).toBeInTheDocument();
  });

  it('a tapped week shows its numbers and sessions; the table lists every week', async () => {
    const repos = createMemoryRepositories();
    await seedScoring(repos, 10);
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('trends');
    const weeks = await screen.findAllByRole('button', { name: /^Week of/ });
    await user.click(weeks.at(-1)!);
    const detail = await screen.findByRole('region', { name: /^Week of/ });
    expect(detail).toHaveTextContent(/1 day/);
    expect(detail).toHaveTextContent(/Scoring trainer/);
    expect(detail).toHaveTextContent(/60\.0/);

    await user.click(screen.getByRole('radio', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Trends by week' });
    expect(within(table).getAllByRole('row')).toHaveLength(13); // header + 12 weeks
  });
});
