/** Phase 39 – play again with one tap, set-up pages that remember, unfinished sessions on Home and Play. */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, bobs27, checkoutDrill, cricket, finishDuel, oneTwentyOne, scoring, setupDrill, x01 } from '@dft/modes';
import { createMemoryRepositories, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
async function start(path: string, repos: Repositories = createMemoryRepositories()) {
  render(<App repos={repos} />);
  await go(path);
  return { user: userEvent.setup(), repos };
}
const save = (repos: Repositories, id: string, modeId: string, config: unknown, events: unknown[], o: object = {}) =>
  repos.sessions.save({ id, modeId, config, events, createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000, finished: false, summary: null, ...o } as unknown as SessionRecord);
const dart = (hit: string) => ({ type: 'dart', hit });
const others = async (repos: Repositories) => (await repos.sessions.list()).filter((s) => s.id !== 's1');
const board = { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: 1, seed: 1, source: { kind: 'fixed', score: 40 } };

describe('Phase 39 – again', () => {
  it.each([
    ['X01', x01.id, { ...DEFAULT_X01_CONFIG, startScore: 40 }, [dart('D20')], 'game', 'Play again'],
    ['X01 against the computer', x01.id, { ...DEFAULT_X01_CONFIG, startScore: 40, players: ['You', 'Computer (Club)'], bots: { 1: 17 }, seed: 1 }, [dart('D20')], 'game', 'Rematch'],
    ['cricket alone', cricket.id, { players: ['You'] }, [20, 19, 18, 17, 16, 15].map((n) => dart(`T${n}`)).concat([dart('Bull'), dart('Bull')]), 'game', 'Play again'],
    ["Bob's 27", bobs27.id, bobs27.defaultConfig, Array.from({ length: 9 }, () => ({ type: 'round', hits: 0 })), 'game', 'Play again'],
    ['121', oneTwentyOne.id, { ...oneTwentyOne.defaultConfig, start: 40, rounds: 1 }, [dart('D20')], 'game', 'Play again'],
    ['duel', finishDuel.id, { ...finishDuel.defaultConfig, min: 40, max: 40, target: 1 }, [dart('D20')], 'game', 'Rematch'],
    ['scoring', scoring.id, { ...scoring.defaultConfig, rounds: 1 }, [1, 2, 3].map(() => ({ ...dart('T20'), aim: 'T20' })), 'game', 'Play again'],
    ['checkout trainer', checkoutDrill.id, board, [dart('D20')], 'session', 'Train again'],
    ['set-up trainer', setupDrill.id, { ...DEFAULT_SETUP_CONFIG, style: 'board', rounds: 1, scores: [200] }, [dart('T20'), dart('T20'), dart('T20')], 'setup', 'Train again'],
  ])('%s: starts the same thing at once', async (_, mode, config, events, page, name) => {
    const repos = createMemoryRepositories();
    await save(repos, 's1', mode, config, events, { finished: true });
    const { user } = await start(`${page}/s1`, repos);
    await user.dblClick(await screen.findByRole('button', { name }, { timeout: 8000 }));
    await waitFor(() => expect(window.location.hash).toMatch(new RegExp(`^#/${page}/(?!s1$)`)));
    const made = await others(repos);
    expect(made).toHaveLength(1); // a double tap starts one
    expect(made[0]).toMatchObject({ modeId: mode, events: [], finished: false });
    expect(await repos.settings.load()).toMatchObject({ lastDrillConfig: null });
    expect((await repos.settings.load()).lastSetups).toBeUndefined();
  }, 15000);

  it('"New set-up" next to it opens the set-up page', async () => {
    const repos = createMemoryRepositories();
    await save(repos, 's1', x01.id, { ...DEFAULT_X01_CONFIG, startScore: 40 }, [dart('D20')], { finished: true });
    const { user } = await start('game/s1', repos);
    await user.click(await screen.findByRole('button', { name: 'New set-up' }));
    expect(window.location.hash).toBe('#/play/x01');
  });

  it('"Weakest first" is weighted anew; chosen finishes stay the ones you chose', async () => {
    const run = async (source: object) => {
      const repos = createMemoryRepositories();
      await save(repos, 's1', checkoutDrill.id, { ...board, source: { kind: 'weighted', min: 40, max: 41, excludeBogeys: true, ...source } }, [{ type: 'dart', hit: 'Miss' }, { type: 'dart', hit: 'Miss' }, { type: 'dart', hit: 'Miss' }], { finished: true });
      const { user } = await start('session/s1', repos);
      await screen.findByRole('button', { name: 'Train again' });
      await user.click(screen.getByRole('button', { name: 'Train again' }));
      await waitFor(async () => expect(await others(repos)).toHaveLength(1));
      return ((await others(repos))[0]!.config as { source: { weights: Record<string, number> } }).source.weights;
    };
    expect(await run({ chosen: true, weights: { 40: 1, 41: 0 } })).toEqual({ 40: 1, 41: 0 });
    cleanup();
    // The training plan's drill of only your weakest finishes: the others have no weight.
    expect(await run({ weights: { 40: 1, 41: 0 } })).toEqual({ 40: 1, 41: 0 });
    cleanup();
    expect((await run({ weights: { 40: 1, 41: 77 } }))[41]).not.toBe(77);
  });
});

describe('Phase 39 – set-up pages remember', () => {
  it('X01: rules, players, computer and "Random" come back, and only the choices are stored', async () => {
    const { user, repos } = await start('play/x01');
    await user.click(await screen.findByRole('button', { name: '301' }));
    await user.clear(screen.getByLabelText('Players'));
    await user.type(screen.getByLabelText('Players'), 'Max, Ann');
    await user.click(screen.getByRole('radio', { name: 'Club' }));
    await user.click(screen.getByRole('radio', { name: 'Random' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await screen.findByRole('region', { name: 'Scores' });
    await go('play/x01');
    expect(await screen.findByLabelText('Players')).toHaveValue('Max, Ann');
    expect(screen.getByLabelText('Start score')).toHaveValue(301);
    for (const name of ['Club', 'Random']) expect(screen.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');
    const kept = (await repos.settings.load()).lastSetups!.x01 as object;
    for (const k of ['seed', 'favouriteDoubles', 'throwSigma', 'bots', 'players']) expect(kept).not.toHaveProperty(k);
  });

  it('duel: "Your level" stays your level', async () => {
    const { user, repos } = await start('play/finish-duel');
    await user.click(await screen.findByRole('radio', { name: '5' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/game/));
    await go('play/finish-duel');
    expect(await screen.findByRole('radio', { name: '5' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Your level' })).toHaveAttribute('aria-checked', 'true');
    expect((await repos.settings.load()).lastSetups!['finish-duel']).toMatchObject({ opponent: 'you' });
  });

  it('scoring: the aim follows your scatter until you pick another', async () => {
    const { user, repos } = await start('play/scoring');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'T19' })).toHaveAttribute('aria-checked', 'true'));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/game/));
    await repos.settings.update({ throwSigma: 5 });
    await go('play/scoring');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'T20' })).toHaveAttribute('aria-checked', 'true'));
    await user.click(screen.getByRole('radio', { name: 'T18' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/game/));
    await go('play/scoring');
    await screen.findByRole('region', { name: 'Where to aim' });
    expect(screen.getByRole('radio', { name: 'T18' })).toHaveAttribute('aria-checked', 'true');
  });

  it.each([
    ['play/x01', x01.id, { opponent: 'gone' }], ['play/121', oneTwentyOne.id, { onMiss: 'gone' }], ['play/finish-duel', finishDuel.id, { opponent: 'gone' }],
  ])('%s: opens with a choice this version doesn\'t know', async (path, mode, choices) => {
    const repos = createMemoryRepositories();
    await repos.settings.update({ lastSetups: { [mode]: choices } });
    await start(path, repos);
    expect(await screen.findByRole('button', { name: 'Start' })).toBeEnabled();
  });

  it('every profile has its own; damaged ones are ignored', async () => {
    const repos = createMemoryRepositories();
    await repos.settings.update({ lastSetups: { cricket: { names: 'Max, Ann' }, x01: { names: 7, startScore: '301', linked: 'x' } } });
    const { user } = await start('play/cricket', repos);
    expect(await screen.findByLabelText('Players')).toHaveValue('Max, Ann');
    await go('play/x01');
    expect(await screen.findByLabelText('Players')).toHaveValue('You');
    expect(screen.getByLabelText('Start score')).toHaveValue(501);
    await go('profiles');
    await user.type(await screen.findByPlaceholderText('Name'), 'Sam');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Profile' })).toHaveDisplayValue('Sam'));
    await go('play/cricket');
    expect(await screen.findByLabelText('Players')).toHaveValue('You');
  });
});

describe('Phase 39 – resume', () => {
  it('Home offers the last one, Play up to three; a set-up drill opens on its own page', async () => {
    const repos = createMemoryRepositories();
    const t = Date.now();
    await save(repos, 'a', setupDrill.id, { ...DEFAULT_SETUP_CONFIG, style: 'board', scores: [200] }, [dart('T20')], { updatedAt: t - 10 });
    for (const [i, id] of ['b', 'c', 'd'].entries()) await save(repos, id, x01.id, { ...DEFAULT_X01_CONFIG, startScore: 301 + i }, [dart('T20')], { updatedAt: t - 100 * (i + 1) });
    await save(repos, 'bad', x01.id, null, [dart('T20')], { updatedAt: t });
    const { user } = await start('', repos);
    const card = await screen.findByRole('region', { name: 'Unfinished' });
    expect(within(card).getAllByRole('button', { name: /^Resume/ })).toHaveLength(1);
    await go('play');
    const list = await screen.findByRole('region', { name: 'Unfinished' });
    expect(within(list).getAllByRole('button', { name: /^Resume/ })).toHaveLength(3);
    await user.click(within(list).getByRole('button', { name: /^Resume: Setup/ }));
    expect(window.location.hash).toBe('#/setup/a');
    expect(await screen.findByLabelText('Remaining')).toHaveTextContent('140');
  });

  it('"Hide" takes them off the page and deletes nothing', async () => {
    const repos = createMemoryRepositories();
    await save(repos, 'a', x01.id, DEFAULT_X01_CONFIG, [dart('T20')]);
    const { user } = await start('play', repos);
    await user.click(within(await screen.findByRole('region', { name: 'Unfinished' })).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Unfinished' })).not.toBeInTheDocument());
    expect(await repos.sessions.list()).toHaveLength(1);
  });
});
