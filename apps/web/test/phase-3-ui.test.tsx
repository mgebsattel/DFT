/** Phase 3 – transitions in the app: setup trainer, set-up advice in Explore, leave values. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { adviseSetup, label } from '@dft/core';
import { createMemoryRepositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function enter(user: ReturnType<typeof userEvent.setup>, aim: string) {
  if (aim[0] === 'T') await user.click(screen.getByRole('button', { name: 'Treble' }));
  if (aim[0] === 'D') await user.click(screen.getByRole('button', { name: 'Double' }));
  await user.click(await screen.findByRole('button', { name: aim }));
}

function setup() {
  const user = userEvent.setup();
  render(<App repos={createMemoryRepositories()} />);
  return { user };
}

describe('Phase 3 – transitions in the app', () => {
  it('opens the setup trainer from the home screen', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: /Setup trainer/ }));
    expect(await screen.findByRole('heading', { name: 'Setup trainer' })).toBeInTheDocument();
  });

  it('quiz: plan a set-up visit and get feedback with reasons', async () => {
    const { user } = setup();
    await go('setup-train');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    const start = Number((await screen.findByLabelText('Start score')).textContent);
    expect(start).toBeGreaterThan(100);
    for (const aim of adviseSetup(start).aims.map(label)) await enter(user, aim);
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText(/Spot on/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why?' }));
    expect(await screen.findByRole('region', { name: 'Setup advice' })).toBeInTheDocument();
  });

  it('at the board: re-plans after each dart and shows the leave', async () => {
    const { user } = setup();
    await go('setup-train');
    await user.click(await screen.findByRole('radio', { name: 'At the board: enter your darts' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    const start = Number((await screen.findByLabelText('Remaining')).textContent);
    await enter(user, 'S20');
    expect(await screen.findByLabelText('Remaining')).toHaveTextContent(String(start - 20));
    await enter(user, 'S20');
    await enter(user, 'S20');
    expect(await screen.findByText(new RegExp(`${start - 60} left`))).toBeInTheDocument();
  });

  it('Explore gives set-up advice above 170 and on bogey numbers', async () => {
    setup();
    await go('explore/237');
    const panel = await screen.findByRole('region', { name: 'Setup advice' });
    expect(within(panel).getByText(/to leave/)).toBeInTheDocument();
    await go('explore/169');
    expect(await screen.findByRole('region', { name: 'Setup advice' })).toBeInTheDocument();
  });

  it('shows how good every leave is', async () => {
    setup();
    await go('explore');
    const table = await screen.findByRole('region', { name: 'Leave values' });
    expect(await within(table).findAllByRole('listitem')).toHaveLength(169);
  });
});
