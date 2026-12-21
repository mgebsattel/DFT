/** Phase 20 – simulated checkouts in the app: choose a spot, your scatter throws, the aim is graded. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, type CheckoutDrillConfig } from '@dft/modes';
import { createMemoryRepositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

function setup() {
  const repos = createMemoryRepositories();
  const user = userEvent.setup();
  render(<App repos={repos} />);
  return { user, repos };
}

describe('Phase 20 – simulated checkouts', () => {
  it('starts a simulated session from the trainer setup', async () => {
    const { user } = setup();
    await go('train');
    await user.click(await screen.findByRole('radio', { name: /Simulated/ }));
    expect(screen.getByText(/lands where your scatter/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText(/^Simulated ·/)).toBeInTheDocument();
    expect(screen.getByText(/Where do you aim/)).toBeInTheDocument();
    expect(screen.queryByText('Plan')).toBeNull(); // no plan before you choose
  });

  it('throws each aim with your scatter and grades it', async () => {
    const { user, repos } = setup();
    const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'sim', rounds: 1, seed: 3, throwSigma: 14, source: { kind: 'fixed', score: 81 } }; // no one-dart finish, so the first dart never ends the round
    await repos.sessions.save({ id: 'sim', modeId: 'checkout-drill', config, events: [], createdAt: 1, updatedAt: 1, finished: false, summary: null });
    await go('session/sim');
    await user.click(await screen.findByRole('radio', { name: 'Board' }));
    await user.click(screen.getByRole('button', { name: 'T19' }));
    const last = await screen.findByRole('status', { name: 'Last dart' });
    expect(last).toHaveTextContent(/Aimed T19/);
    expect(last).toHaveTextContent(/best aim|Better/);
    for (let i = 0; i < 2 && !screen.queryByRole('button', { name: 'Next' }); i++) {
      await user.click(screen.getByRole('button', { name: 'T19' }));
    }
    const feedback = await screen.findByRole('region', { name: 'Your aims' });
    expect(within(feedback).getAllByRole('listitem').length).toBeGreaterThanOrEqual(1);
    expect(within(feedback).getAllByText(/T19/).length).toBeGreaterThanOrEqual(1);
  });

  it('a simulated session does not leave its scatter in later drills', async () => {
    const { user, repos } = setup();
    await go('train');
    await user.click(await screen.findByRole('radio', { name: /Simulated/ }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await screen.findByText(/^Simulated ·/);
    await go('train');
    await user.click(await screen.findByRole('radio', { name: /At the board/ }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await screen.findByText(/^At the board ·/);
    const latest = (await repos.sessions.list({ modeId: 'checkout-drill' })).sort((a, b) => b.createdAt - a.createdAt || (a.config as CheckoutDrillConfig).style.localeCompare((b.config as CheckoutDrillConfig).style))[0]!;
    expect((latest.config as CheckoutDrillConfig).style).toBe('board');
    expect((latest.config as CheckoutDrillConfig).throwSigma).toBeUndefined(); // standard engine: no scatter
  });

  it('grades a simulated round by its aims, not by whether the scatter checked out', async () => {
    const { user, repos } = setup();
    const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'sim', rounds: 1, seed: 3, throwSigma: 14, source: { kind: 'fixed', score: 81 } };
    await repos.sessions.save({ id: 'sim2', modeId: 'checkout-drill', config, events: [], createdAt: 1, updatedAt: 1, finished: false, summary: null });
    await go('session/sim2');
    expect(await screen.findByText(/best aims 0\/0/)).toBeInTheDocument();
    await user.click(await screen.findByRole('radio', { name: 'Board' }));
    for (let i = 0; i < 3 && !screen.queryByRole('button', { name: 'Next' }); i++) {
      await user.click(screen.getByRole('button', { name: 'T19' }));
    }
    expect(await screen.findByRole('heading', { name: /Best aim with every dart|aims the best/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Result')).toHaveTextContent(/Your scatter: (checked out|bust|\d+ left)/i);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const done = await screen.findByRole('heading', { name: 'Session done' });
    const stats = done.parentElement!.querySelector('.stats')!;
    expect(stats.firstElementChild).toHaveTextContent(/best aims/);
    expect(stats).toHaveTextContent(/checked out \(your scatter decides\)/);
    expect(stats).not.toHaveTextContent(/success/);
  });

  it('offers zoom-to-tap while aiming, off until you tick it', async () => {
    const { user, repos } = setup();
    const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'sim', rounds: 1, seed: 3, throwSigma: 14, source: { kind: 'fixed', score: 81 } };
    await repos.sessions.save({ id: 'sim3', modeId: 'checkout-drill', config, events: [], createdAt: 1, updatedAt: 1, finished: false, summary: null });
    await go('session/sim3');
    await user.click(await screen.findByRole('radio', { name: 'Board' }));
    const box = screen.getByRole('checkbox', { name: 'Zoom to tap' });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(box).toBeChecked();
    expect((await repos.settings.load()).aimZoom).toBe(true);
    expect((await repos.settings.load()).boardZoom).toBeUndefined(); // the board-mode setting stays as it was
    await user.click(screen.getByRole('button', { name: 'T19' }));
    expect(screen.queryByRole('status', { name: 'Last dart' })).toBeNull(); // first tap zooms in
    expect(screen.getByRole('status', { name: 'Zoomed' })).toBeInTheDocument();
  });
});
