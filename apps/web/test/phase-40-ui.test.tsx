/** Phase 40 – Cricket's set-up, hint, computer and linked games; the saved out rule on the 121 and duel pages; the Insights warm-up. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { cricket, finishDuel, oneTwentyOne } from '@dft/modes';
import { createMemoryRepositories, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

const SLOW = { timeout: 5000 };
type User = ReturnType<typeof userEvent.setup>;
async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
async function open(path: string, repos: Repositories = createMemoryRepositories()) {
  render(<App repos={repos} />);
  await go(path);
  return { user: userEvent.setup(), repos };
}
async function dart(user: User, hit: string) {
  if (hit[0] === 'T') await user.click(await screen.findByRole('button', { name: 'Treble' }));
  await user.click(await screen.findByRole('button', { name: hit }));
}
const save = (repos: Repositories, config: unknown, hits: string[], o: object = {}) => repos.sessions.save({
  id: 'c', modeId: cricket.id, config, events: hits.map((hit) => ({ type: 'dart', hit })), createdAt: Date.now(), updatedAt: Date.now(), finished: false, summary: null, ...o,
} as unknown as SessionRecord);
const only = async (repos: Repositories) => {
  await waitFor(async () => expect(await repos.sessions.list()).toHaveLength(1));
  return (await repos.sessions.list())[0]!;
};
const events = async (repos: Repositories) => (await repos.sessions.get('c'))!.events as { type: string; hit?: string; aim?: string; ownAim?: boolean; bot?: boolean }[];
const HINTS = { players: ['You'], hints: true, throwSigma: 17 };
const ALL = ['T20', 'T19', 'T18', 'T17', 'T16', 'T15', 'Bull', 'Bull'];

describe('Phase 40 – Cricket set-up', () => {
  it('the computer, linked profiles, who throws first; remembered for next time', async () => {
    const repos = createMemoryRepositories();
    const sam = await repos.profiles.create('Sam');
    await repos.settings.update({ throwSigma: 12 });
    const { user } = await open('play/cricket', repos);
    await user.click(await screen.findByRole('checkbox', { name: 'Sam' }));
    await user.click(screen.getByRole('radio', { name: 'Club' }));
    await user.click(screen.getByRole('radio', { name: 'Computer (Club)' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect((await only(repos)).config).toMatchObject({
      players: ['You', 'Sam', 'Computer (Club)'], profiles: ['default', sam.id, null], bots: { 2: 17 }, firstThrow: 2, seed: expect.any(Number), hints: true, throwSigma: 12,
    });
    expect((await repos.settings.load()).lastSetups!.cricket).toMatchObject({ opponent: 'club', linked: [sam.id], first: '2', hints: true });
    await go('play/cricket');
    expect(await screen.findByRole('checkbox', { name: 'Sam' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Club' })).toBeChecked();
  });
});

describe('Phase 40 – playing Cricket', () => {
  it('names an aim and stores it with the dart, or the one you say', async () => {
    const repos = createMemoryRepositories();
    await save(repos, HINTS, []);
    const { user } = await open('game/c', repos);
    const hint = await screen.findByRole('status', { name: 'Hint' });
    expect(hint).toHaveTextContent(/Close.*3 marks to go/);
    await dart(user, 'S5');
    await user.click(screen.getByRole('button', { name: 'Change aim' }));
    await dart(user, 'T18');
    await dart(user, 'S18');
    const [first, second] = await events(repos);
    expect(first).toMatchObject({ hit: 'S5', aim: expect.stringMatching(/^T/) });
    expect(first).not.toHaveProperty('ownAim');
    expect(second).toMatchObject({ hit: 'S18', aim: 'T18', ownAim: true });
  });
  it('without hints (and in older games) it suggests and stores nothing', async () => {
    const repos = createMemoryRepositories();
    await save(repos, { players: ['You'] }, []);
    const { user } = await open('game/c', repos);
    await dart(user, 'T20');
    expect(await screen.findByLabelText('You, 20: closed')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Hint' })).toBeNull();
    expect(await events(repos)).toEqual([{ type: 'dart', hit: 'T20' }]);
  });
  it('the computer throws its visit by itself, your input waits, and undo takes back both', async () => {
    const repos = createMemoryRepositories();
    await save(repos, { ...HINTS, players: ['You', 'Computer (Club)'], bots: { 1: 17 }, seed: 3 }, []);
    const { user } = await open('game/c', repos);
    for (const h of ['Miss', 'Miss', 'Miss']) await dart(user, h);
    expect(screen.getByRole('status', { name: 'Hint' })).toHaveTextContent('The computer is throwing');
    expect(screen.getByRole('button', { name: 'Miss' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Miss' })).toBeEnabled(), SLOW);
    const thrown = await events(repos);
    expect(thrown.filter((e) => e.bot)).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect((await events(repos)).filter((e) => e.type === 'undo')).toHaveLength(4));
    expect(screen.getByText('You · dart 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Miss' })).toBeEnabled();
  }, 15000);
  it('a game someone else recorded: your win, your marks', async () => {
    const repos = createMemoryRepositories();
    const owner = await repos.profiles.create('Sam');
    const hits = ['Miss', 'Miss', 'Miss', 'T20', 'T19', 'T18', 'Miss', 'Miss', 'Miss', 'T17', 'T16', 'T15', 'Miss', 'Miss', 'Miss', 'Bull', 'Bull'];
    await save(repos, { players: ['Sam', 'Max'], profiles: [owner.id, 'default'] }, hits, { profileId: owner.id, finished: true, summary: { marksPerRound: 0, perRound: [0, 8.25] } });
    await open('game/c', repos);
    expect(await screen.findByRole('heading', { name: 'You win!' })).toBeInTheDocument();
    expect(screen.getByText(/Sam 0\.00 · Max 8\.25/)).toBeInTheDocument();
    await go('history');
    expect(await screen.findByText('Cricket · Sam v Max')).toBeInTheDocument();
    expect(screen.getByText('8.25 MPR')).toBeInTheDocument();
  });
  it('the last dart alone is a first best the next game can beat', async () => {
    const repos = createMemoryRepositories();
    await save(repos, { players: ['You'] }, ['Miss', ...ALL], { id: 'old', finished: true, createdAt: 1 });
    await save(repos, { players: ['You'] }, ALL.slice(0, 7));
    const { user } = await open('game/c', repos);
    await user.click(await screen.findByRole('button', { name: 'Bull' }));
    expect(await screen.findByText(/Cricket alone: fewest darts/)).toBeInTheDocument();
  });
});

describe('Phase 40 – the out rule you use', () => {
  const master = async () => {
    const repos = createMemoryRepositories();
    await repos.settings.update({ outRule: 'master' });
    return repos;
  };
  it('121 plays it and says so', async () => {
    const { user, repos } = await open('play/121', await master());
    expect(await screen.findByText(/Played with master out/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await only(repos)).toMatchObject({ modeId: oneTwentyOne.id, config: { outRule: 'master' } });
    expect((await repos.settings.load()).lastSetups!['121']).not.toHaveProperty('outRule');
  });
  it('the duel plays it, also when it checks the range: 162 needs master out', async () => {
    const { user, repos } = await open('play/finish-duel', await master());
    expect(await screen.findByText(/Played with master out/)).toBeInTheDocument();
    const low = screen.getByLabelText('Lowest finish'), high = screen.getByLabelText('Highest finish');
    await user.clear(low); await user.type(low, '162');
    await user.clear(high); await user.type(high, '162');
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await only(repos)).toMatchObject({ modeId: finishDuel.id, config: { outRule: 'master', min: 162, max: 162 } });
  });
});

describe('Phase 40 – Insights', () => {
  it('says the same about your warm-up as the Session curve', async () => {
    const repos = createMemoryRepositories();
    const DAY = 86_400_000, now = Date.now();
    for (let i = 1; i <= 4; i++) {
      const hits = [...Array(9).fill('S20'), ...Array.from({ length: 21 }, (_, k) => (k % 3 ? 'S20' : 'T20'))] as string[];
      await repos.sessions.save({ id: `w${i}`, modeId: 'scoring', config: { aim: 'T20', rounds: null }, events: hits.map((hit) => ({ type: 'dart', hit, aim: 'T20' })), createdAt: now - i * DAY, updatedAt: now - i * DAY, finished: true, summary: null } as unknown as SessionRecord);
    }
    await open('curve', repos);
    const text = (await screen.findByText(/Your first 9 darts hit \d+ points less/)).textContent!;
    await go('insights');
    const card = await screen.findByRole('region', { name: 'Misses' }, SLOW);
    expect(within(card).getByText((_, el) => el?.tagName === 'P' && el.textContent!.startsWith(text))).toBeInTheDocument();
  }, 15000);
});
