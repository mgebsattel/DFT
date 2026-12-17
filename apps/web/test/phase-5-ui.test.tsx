/** Phase 5 – X01 and training games in the app. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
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

type User = ReturnType<typeof userEvent.setup>;
async function dart(user: User, aim: string) {
  if (aim[0] === 'T') await user.click(await screen.findByRole('button', { name: 'Treble' }));
  if (aim[0] === 'D') await user.click(await screen.findByRole('button', { name: 'Double' }));
  await user.click(await screen.findByRole('button', { name: aim }));
}

describe('Phase 5 – games in the app', () => {
  it('opens every mode from the Play page in the top menu', async () => {
    const { user } = setup();
    await go('');
    await user.click(await screen.findByRole('link', { name: 'Play' }));
    for (const name of ['Checkout trainer', 'Setup trainer', 'X01', 'Around the Clock', "Bob's 27", 'Cricket']) {
      expect(await screen.findByRole('button', { name: new RegExp(`^${name}`) })).toBeEnabled();
    }
    await user.click(screen.getByRole('button', { name: /^Cricket/ }));
    expect(await screen.findByRole('heading', { name: 'Cricket' })).toBeInTheDocument();
  });

  it('plays an X01 leg with checkout hints', async () => {
    const { user } = setup();
    await go('');
    await user.click(await screen.findByRole('button', { name: /^X01/ }));
    const start = await screen.findByLabelText('Start score');
    await user.clear(start);
    await user.type(start, '81');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    const board = await screen.findByRole('region', { name: 'Scores' });
    expect(within(board).getByLabelText('You: 81 left')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('status', { name: 'Hint' })).toHaveTextContent(/T19\s*D12/));
    await dart(user, 'T19');
    await waitFor(() => expect(screen.getByRole('status', { name: 'Hint' })).toHaveTextContent(/^Checkout\s*D12/));
    await dart(user, 'D12');
    expect(await screen.findByText(/You win/)).toBeInTheDocument();
  });

  it('plays Around the Clock', async () => {
    const { user } = setup();
    await go('play/around-the-clock');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    expect(await screen.findByLabelText('Target')).toHaveTextContent('1');
    await dart(user, 'S1');
    expect(screen.getByLabelText('Target')).toHaveTextContent('2');
  });

  it("plays Bob's 27", async () => {
    const { user } = setup();
    await go('play/bobs-27');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    expect(await screen.findByLabelText('Target')).toHaveTextContent('D1');
    await user.click(screen.getByRole('button', { name: '2 hits' }));
    expect(screen.getByLabelText('Score')).toHaveTextContent('31');
    expect(screen.getByLabelText('Target')).toHaveTextContent('D2');
  });

  it('plays Cricket', async () => {
    const { user } = setup();
    await go('play/cricket');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    await dart(user, 'T20');
    expect(await screen.findByLabelText('You, 20: closed')).toBeInTheDocument();
  });

  it('shows the X01 dashboard on the stats screen', async () => {
    const { user } = setup();
    await go('play/x01');
    const start = await screen.findByLabelText('Start score');
    await user.clear(start);
    await user.type(start, '40');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await screen.findByRole('region', { name: 'Scores' });
    await dart(user, 'D20');
    await screen.findByText(/You win/);
    await go('stats');
    const x = await screen.findByRole('region', { name: 'X01' });
    expect(within(x).getByText('3-dart average')).toBeInTheDocument();
    expect(within(x).getByText('3-dart average').previousSibling).toHaveTextContent('120.0'); // 40 points in 1 dart
  });

  it('lists games in History and exports / imports them', async () => {
    const { user, repos } = setup();
    await go('play/bobs-27');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    await screen.findByLabelText('Score');
    await go('history');
    expect(await screen.findByText(/Bob's 27/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
    const [s] = await repos.sessions.list();
    const file = new File([JSON.stringify({ format: 'dft-export', version: 1, exportedAt: 1, sessions: [{ ...s, id: 'other' }] })], 'dft.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('Import'), file);
    expect(await screen.findByRole('status')).toHaveTextContent('1 added');
    expect(await repos.sessions.list()).toHaveLength(2);
  });

  it('lets you choose who throws first in X01', async () => {
    const { user } = setup();
    await go('play/x01');
    const players = await screen.findByLabelText('Players');
    await user.clear(players);
    await user.type(players, 'You, Sam');
    await user.click(screen.getByRole('radio', { name: 'Sam' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    const sam = await screen.findByLabelText('Sam: 501 left');
    expect(sam).toHaveClass('on');
    expect(screen.getByLabelText('You: 501 left')).not.toHaveClass('on');
  });
});

