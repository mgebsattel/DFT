/** Phase 11 – the doubles report and today's training plan in the app. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { oneTwentyOne } from '@dft/modes';
import { createMemoryRepositories, newSessionId, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

/** A finished 121 session with `n` darts at `d`, `hits` of them in. */
async function seedDoubles(repos: Repositories, d: string, n: number, hits: number) {
  const now = Date.now();
  const events = Array.from({ length: n }, (_, i) => ({ type: 'dart', hit: i < hits ? d : `S${d.slice(1)}`, aim: d }));
  await repos.sessions.save({ id: newSessionId(), modeId: oneTwentyOne.id, config: { ...oneTwentyOne.defaultConfig, rounds: null }, events, createdAt: now, updatedAt: now, finished: true, summary: null } as SessionRecord);
}

describe('Phase 11 – plan and doubles in the app', () => {
  beforeEach(() => localStorage.clear());

  it('shows today\'s plan on the home page; starting an item opens it, and the plan remembers it', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('');
    const plan = await screen.findByRole('region', { name: "Today's training" });
    const items = within(plan).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent(/Warm-up/);
    await user.click(within(items[0]!).getByRole('button', { name: 'Start' }));
    expect(await screen.findByLabelText('Target')).toHaveTextContent('1'); // Around the Clock
    await go('');
    const again = await screen.findByRole('region', { name: "Today's training" });
    expect(within(within(again).getAllByRole('listitem')[0]!).getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  });

  it('shows your doubles: safest first, where misses go, and makes them your favourites', async () => {
    const repos = createMemoryRepositories();
    await seedDoubles(repos, 'D16', 30, 15);
    await seedDoubles(repos, 'D10', 20, 1);
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('doubles');
    const report = await screen.findByRole('region', { name: 'Your doubles' });
    expect(report).toHaveTextContent(/Safest: D16/);
    const table = within(report).getByRole('table');
    expect(within(table).getByRole('row', { name: /D16 30 50%/ })).toBeInTheDocument();
    await user.click(within(report).getByRole('button', { name: /Make D16 my favourite/ }));
    expect((await repos.settings.load()).favouriteDoubles).toEqual([16]);
  });
});
