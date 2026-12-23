/** Phase 35 – the finish duel in the app. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { finishDuel, type FinishDuelConfig, type FinishDuelEvent } from '@dft/modes';
import { createMemoryRepositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
const SLOW = { timeout: 6000 };
const you = (...hits: string[]): FinishDuelEvent[] => hits.map((hit) => ({ type: 'dart', hit }));
const bot = (...hits: string[]): FinishDuelEvent[] => hits.map((hit) => ({ type: 'dart', hit, bot: true }));

async function open(config: Partial<FinishDuelConfig>, events: FinishDuelEvent[] = []) {
  const repos = createMemoryRepositories();
  await repos.sessions.save({ id: 'd', modeId: finishDuel.id, config: { ...finishDuel.defaultConfig, min: 40, max: 40, seed: 7, ...config }, events, createdAt: 1, updatedAt: 1, finished: false, summary: null } as SessionRecord);
  render(<App repos={repos} />);
  await go('game/d');
  return { repos, user: userEvent.setup() };
}
const stored = async (repos: ReturnType<typeof createMemoryRepositories>) => (await repos.sessions.get('d'))!.events as FinishDuelEvent[];
async function dart(user: ReturnType<typeof userEvent.setup>, name: string) {
  if (name[0] === 'D') await user.click(screen.getByRole('button', { name: 'Double' }));
  await user.click(screen.getByRole('button', { name }));
}

describe('Phase 35 – finish duel in the app', () => {
  it('starts from the Play page with a range, an opponent and the rounds to win', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('play');
    await user.click(within(await screen.findByRole('region', { name: 'Finishing' })).getByRole('button', { name: /^Finish duel/ }));
    expect(await screen.findByRole('heading', { name: 'Finish duel' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '2–40' }));
    await user.click(screen.getByRole('radio', { name: 'Pro' }));
    await user.click(screen.getByRole('radio', { name: '5' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(async () => expect(await repos.sessions.list()).toHaveLength(1));
    const [s] = await repos.sessions.list();
    expect(s!.config).toMatchObject({ min: 2, max: 40, target: 5, opponent: { name: 'Pro', sigma: 7 }, firstThrow: 0 });
    expect(await screen.findByLabelText('Scores')).toHaveTextContent(/Computer \(Pro\)/);
  });

  it('refuses a range without a finish', async () => {
    const user = userEvent.setup();
    render(<App repos={createMemoryRepositories()} />);
    await go('play/finish-duel');
    const low = await screen.findByRole('spinbutton', { name: 'Lowest finish' }).catch(() => screen.getByLabelText('Lowest finish'));
    const high = screen.getByLabelText('Highest finish');
    await user.clear(low); await user.type(low, '162');
    await user.clear(high); await user.type(high, '163');
    expect(await screen.findByRole('alert')).toHaveTextContent(/No finishes/);
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
  });

  it('the computer throws its visit by itself, your input waits, and undo takes back both', async () => {
    const { repos, user } = await open({ opponent: { name: 'Beginner', sigma: 28 } });
    await screen.findByLabelText('Scores');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Miss' }));
    expect(screen.getByRole('button', { name: 'Miss' })).toBeDisabled();
    const input = document.querySelector('.play-input')!.firstElementChild;
    // With this seed the beginner misses 40 with its first three darts.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Miss' })).toBeEnabled(), SLOW);
    expect(document.querySelector('.play-input')!.firstElementChild).toBe(input);
    const events = await stored(repos);
    expect(events.filter((e) => e.type === 'dart' && e.bot).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await stored(repos)).toHaveLength(events.length * 2 - 2));
    expect(screen.getByRole('button', { name: 'Miss' })).toBeEnabled();
  }, 10_000);

  it('goes on when it is reopened during the computer\'s turn; no undo before your first dart', async () => {
    const { repos } = await open({ firstThrow: 1 }, bot('Miss'));
    await screen.findByLabelText('Scores');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    await waitFor(async () => expect((await stored(repos)).length).toBeGreaterThan(1), SLOW);
  });

  it('says who won each round and the duel', async () => {
    const { repos, user } = await open({ target: 2 }, [...you('D20'), ...bot('Miss', 'Miss', 'Miss')]);
    expect(await screen.findByRole('status', { name: 'Last round' })).toHaveTextContent(/You checked out 40 in 1 dart/);
    await dart(user, 'D20');
    expect(await screen.findByRole('heading', { name: /You win 2–0/ })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Rounds' })).getAllByRole('listitem')).toHaveLength(2);
    expect((await repos.sessions.get('d'))!.finished).toBe(true);
    await go('history');
    expect(await screen.findByText(/Finish duel · 40 · v Computer/)).toBeInTheDocument();
    expect(screen.getByText('2–0')).toBeInTheDocument();
  });

  it('can be stopped', async () => {
    const { user } = await open({}, you('Miss'));
    await user.click(await screen.findByRole('button', { name: 'End duel' }));
    expect(await screen.findByRole('heading', { name: /Stopped at 0–0/ })).toBeInTheDocument();
  });
});
