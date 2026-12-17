/** Phase 4 – probabilistic engine in the app: skill setting, calibration, probabilities in explanations. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, checkoutDrill, type CheckoutDrillConfig, type DrillEvent } from '@dft/modes';
import { createMemoryRepositories, type Repositories } from '@dft/storage';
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

/** A board session in which the player threw `hits` (each at whatever the plan said). */
async function boardSession(repos: Repositories, hits: string[]) {
  const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: null, seed: 3, source: { kind: 'fixed', score: 100 } };
  const events: DrillEvent[] = hits.map((hit) => ({ type: 'dart', hit }));
  await repos.sessions.save({ id: 'b1', modeId: checkoutDrill.id, config, events, createdAt: 1, updatedAt: 1, finished: false, summary: null });
}

describe('Phase 4 – probabilistic engine in the app', () => {
  it('switches to "My skill" and explains routes with probabilities', async () => {
    const { user } = setup();
    await go('strategy');
    await user.click(await screen.findByRole('radio', { name: /My skill/ }));
    await user.click(screen.getByRole('radio', { name: /Club/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await go('explore/81');
    const panel = await screen.findByRole('region', { name: 'Route explanation' });
    expect(within(panel).getByText(/finishes 81 in [\d.]+% of visits/)).toBeInTheDocument();
  });

  it('calibrates the skill level from darts logged at the board', async () => {
    const repos = createMemoryRepositories();
    // 60 darts at the board; only those thrown while a plan was on screen count (the others had no checkout to aim at).
    await boardSession(repos, Array.from({ length: 60 }, (_, i) => (i % 4 === 0 ? 'T20' : i % 4 === 1 ? 'S20' : i % 4 === 2 ? 'S5' : 'S1')));
    const { user } = setup(repos);
    await go('strategy');
    await user.click(await screen.findByRole('radio', { name: /My skill/ }));
    await screen.findByText(/^\d+ darts · T20/);
    const mine = screen.getByRole('radio', { name: /From my darts/ });
    await user.click(mine);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const s = await repos.settings.load();
    expect(s.engine).toBe('skill');
    expect(s.skillSource).toBe('calibrated');
    expect(s.throwSigma).toBeGreaterThan(3);
  });

  it('asks for more darts before calibrating', async () => {
    const repos = createMemoryRepositories();
    await boardSession(repos, ['T20', 'S20', 'S1']);
    const { user } = setup(repos);
    await go('strategy');
    await user.click(await screen.findByRole('radio', { name: /My skill/ }));
    await screen.findByText(/3 darts logged/);
    expect(screen.getByRole('radio', { name: /From my darts/ })).toBeDisabled();
  });

  it('drills started with "My skill" plan with the player\'s throw model', async () => {
    const { user, repos } = setup();
    const s = await repos.settings.load();
    await repos.settings.save({ ...s, engine: 'skill', throwSigma: 28, skillSource: 'beginner' });
    await go('train');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    await screen.findByLabelText('Finish');
    const [session] = await repos.sessions.list();
    expect((session!.config as CheckoutDrillConfig).throwSigma).toBe(28);
  });
});

describe('Phase 4 – later addition: decision tree on the Explore page', () => {
  it('shows what each likely dart leaves for your route and what to do next', async () => {
    const { user } = setup();
    await go('explore/72');
    const tree = await screen.findByRole('region', { name: 'Decision tree' });
    const own = within(tree).getByLabelText('Your route');
    await user.clear(own);
    await user.type(own, 'T16 D12');
    await user.click(within(tree).getByRole('button', { name: 'Show' }));
    expect(within(tree).getByText(/checks out/)).toBeInTheDocument();
    // Dart 1 at T16: S16 leaves 56.
    const s16 = within(tree).getByRole('group', { name: 'S16: 56 left' });
    expect(s16).toBeInTheDocument();
    // Open it: the darts after that, with what they leave.
    await user.click(within(s16).getAllByText('S16')[0]!);
    expect(within(s16).getAllByRole('group', { name: /: (\d+ left|checkout|bust)$/ }).length).toBeGreaterThan(1);
  });
});

