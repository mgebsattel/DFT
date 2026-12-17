/** Phase 13 – your week on the home page, editing goals, and new bests on a summary. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scoring } from '@dft/modes';
import { createMemoryRepositories, newSessionId, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

/** Local noon, `daysAgo` days before "today". */
const noon = (daysAgo: number) => { const d = new Date(2026, 11, 17, 12); d.setDate(d.getDate() - daysAgo); return d.getTime(); };

async function seedScoring(repos: Repositories, daysAgo: number, perVisit: 'T20' | 'S20', visits = 10) {
  const events = Array.from({ length: visits * 3 }, () => ({ type: 'dart', hit: perVisit, aim: 'T20' }));
  const id = newSessionId();
  const t = noon(daysAgo);
  await repos.sessions.save({ id, modeId: scoring.id, config: { aim: 'T20', rounds: visits }, events, createdAt: t, updatedAt: t, finished: true, summary: null } as SessionRecord);
  return id;
}

describe('Phase 13 – goals and streaks in the app', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 17, 12)); });
  afterEach(() => vi.useRealTimers());

  it('home shows your streak and this week\'s goals; goals can be changed', async () => {
    const repos = createMemoryRepositories();
    await seedScoring(repos, 1, 'S20');
    await seedScoring(repos, 2, 'S20');
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('');
    const week = await screen.findByRole('region', { name: 'Your week' });
    expect(within(week).getByLabelText('Streak')).toHaveTextContent('2');
    expect(week).toHaveTextContent(/train today to keep it/i);
    expect(within(week).getByRole('progressbar', { name: /Train on 4 days/ })).toHaveAttribute('aria-valuenow', '2');

    await user.click(within(week).getByRole('link', { name: 'Goals' }));
    const editor = await screen.findByRole('region', { name: 'Weekly goals' });
    await user.click(within(editor).getByRole('button', { name: 'Add a goal' }));
    await user.selectOptions(within(editor).getAllByRole('combobox').at(-1)!, 'scoring');
    expect((await repos.settings.load()).goals).toEqual([{ kind: 'days', target: 4 }, { kind: 'scoring', target: 60 }]);
  });

  it('a summary says when a session sets a new best', async () => {
    const repos = createMemoryRepositories();
    await seedScoring(repos, 3, 'S20');
    const id = await seedScoring(repos, 0, 'T20');
    render(<App repos={repos} />);
    await go(`game/${id}`);
    const banner = await screen.findByRole('status', { name: 'New best' });
    expect(banner).toHaveTextContent(/Scoring trainer: average.*180/);
  });
});
