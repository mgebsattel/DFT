/** Phase 7 – profiles and insights in the app. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, checkoutDrill, type CheckoutDrillConfig, type DrillEvent } from '@dft/modes';
import { DEFAULT_PROFILE_ID, createMemoryRepositories, scopeToProfile, type Repositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

function setup(repos: Repositories = createMemoryRepositories()) {
  const user = userEvent.setup();
  render(<App repos={repos} />);
  return { user, repos };
}

/** A board drill at 32 where D16 is always missed into S16 and everything else into its single. */
async function seedWeakD16(repos: Repositories) {
  const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: null, seed: 1, source: { kind: 'fixed', score: 32 } };
  let state = checkoutDrill.init(config);
  const events: DrillEvent[] = [];
  for (let i = 0; i < 90; i++) {
    const aim = checkoutDrill.plan(state)![0]!;
    const e: DrillEvent = { type: 'dart', hit: aim === 'D16' ? 'S16' : aim === 'Bull' ? '25' : `S${aim.slice(1)}` };
    events.push(e);
    state = checkoutDrill.apply(state, e);
  }
  await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.save({ id: 'drill', modeId: 'checkout-drill', config, events, createdAt: Date.now(), updatedAt: Date.now(), finished: false, summary: null });
}

describe('Phase 7 – profiles and insights in the app', () => {
  it('adds a profile, switches to it and keeps history and settings apart', async () => {
    const repos = createMemoryRepositories();
    await seedWeakD16(repos);
    const { user } = setup(repos);
    await go('history');
    expect(await screen.findByText(/At the board/)).toBeInTheDocument();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Profile' }), '__manage');
    await user.type(await screen.findByPlaceholderText('Name'), 'Sam');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Profile' })).toHaveDisplayValue('Sam'));
    await go('history');
    await waitFor(() => expect(screen.queryByText(/At the board/)).not.toBeInTheDocument());
    // Back to the first profile: its history is still there.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Profile' }), DEFAULT_PROFILE_ID);
    expect(await screen.findByText(/At the board/)).toBeInTheDocument();
  });

  it('counts an X01 game between two profiles for both', async () => {
    const repos = createMemoryRepositories();
    const sam = await repos.profiles.create('Sam');
    const { user } = setup(repos);
    await go('play/x01');
    await user.click(await screen.findByRole('checkbox', { name: 'Sam' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByLabelText('Sam: 501 left')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Treble' }));
    await user.click(screen.getByRole('button', { name: 'T20' }));
    const [g] = await repos.sessions.list();
    expect((g!.config as { profiles: string[] }).profiles).toEqual([DEFAULT_PROFILE_ID, sam.id]);
    expect(await scopeToProfile(repos, sam.id).sessions.get(g!.id)).toMatchObject({ seat: 1 });
  });

  it('shows insights with what to practise', async () => {
    const repos = createMemoryRepositories();
    await seedWeakD16(repos);
    setup(repos);
    await go('stats');
    expect(await screen.findByRole('link', { name: /Insights/ })).toHaveAttribute('href', '#/insights');
    await go('insights');
    const practise = await screen.findByRole('region', { name: 'What to practise' }, { timeout: 5000 });
    expect(within(practise).getByText('Practise D16')).toBeInTheDocument();
    const targets = screen.getByRole('region', { name: 'Targets' });
    expect(within(targets).getByText('D16')).toBeInTheDocument();
    expect(within(targets).getAllByText('worse').length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Misses' })).toHaveTextContent(/dartboard input/);
  });
});
