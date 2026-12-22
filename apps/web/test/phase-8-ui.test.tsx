/** Phase 8 – the dartboard in every game, X01 visit totals, and your throw on screen. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { aimPoint, parseSegment } from '@dft/core';
import type { X01Event } from '@dft/modes';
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

type User = ReturnType<typeof userEvent.setup>;

async function startX01(user: User, start: number, opponent?: string) {
  await go('play/x01');
  const field = await screen.findByLabelText('Start score');
  await user.clear(field);
  await user.type(field, String(start));
  if (opponent) await user.click(screen.getByRole('radio', { name: opponent }));
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByRole('region', { name: 'Scores' });
}

async function enterTotal(user: User, total: number) {
  for (const ch of String(total)) await user.click(within(screen.getByRole('group', { name: 'Visit total keypad' })).getByRole('button', { name: ch }));
  await user.click(screen.getByRole('button', { name: 'Enter score' }));
}

describe('Phase 8 – where your darts land, in the app', () => {
  it('enters an X01 visit as a total; a checkout asks how many darts it took', async () => {
    const { user, repos } = setup();
    await startX01(user, 301);
    await user.click(await screen.findByRole('radio', { name: 'Visit total' }));
    await enterTotal(user, 140);
    expect(await screen.findByLabelText('You: 161 left')).toBeInTheDocument();
    await enterTotal(user, 179);
    expect(await screen.findByRole('alert')).toHaveTextContent(/179/);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await enterTotal(user, 100);
    await enterTotal(user, 61);
    await user.click(await screen.findByRole('button', { name: '2 darts' }));
    expect(await screen.findByRole('heading', { name: 'You win!' })).toBeInTheDocument();
    const [s] = await repos.sessions.list();
    expect((s!.events as X01Event[]).map((e) => e.type)).toEqual(['visit', 'visit', 'visit']);
    // The choice is remembered for the next game.
    expect((await repos.settings.load()).x01Entry).toBe('total');
  });

  it('undo after a total against the computer takes back its darts and your total', async () => {
    const { user } = setup();
    await startX01(user, 501, 'Club');
    await user.click(await screen.findByRole('radio', { name: 'Visit total' }));
    await enterTotal(user, 60);
    expect(await screen.findByLabelText('You: 441 left', {}, { timeout: 4000 })).toBeInTheDocument();
    // Wait for the computer's visit to finish: your turn again.
    await screen.findByText(/You · dart 1/, {}, { timeout: 4000 });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByLabelText('You: 501 left')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Computer \(Club\): 501 left/)).toBeInTheDocument();
  });

  it("plays Bob's 27 dart by dart on the board and shows where the darts landed", async () => {
    const { user } = setup();
    await go('play/bobs-27');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    await user.click(await screen.findByRole('radio', { name: 'Board' }));
    const board = await screen.findByRole('group', { name: 'Dartboard' });
    // Five rounds without a hit: 27 → 25 → 21 → 15 → 7 → out.
    for (let i = 0; i < 15; i++) await user.click(within(board).getByRole('button', { name: 'Miss' }));
    expect(await screen.findByRole('heading', { name: 'Out at D5' })).toBeInTheDocument();
    const report = screen.getByRole('region', { name: 'Your throw' });
    expect(within(report).getByText(/15 darts/)).toBeInTheDocument();
    expect(within(report).getAllByTestId('landing')).toHaveLength(15);
  });

  it('keeps board positions in Around the Clock and Cricket', async () => {
    const { user, repos } = setup();
    await go('play/around-the-clock');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    await user.click(await screen.findByRole('radio', { name: 'Board' }));
    await user.click(within(await screen.findByRole('group', { name: 'Dartboard' })).getByRole('button', { name: 'S1' }));
    const [s] = await repos.sessions.list();
    expect(s!.events[0]).toMatchObject({ type: 'dart', hit: 'S1', aim: 'S1', at: expect.any(Object) });
  });

  it('shows your drift and grouping on the Insights page, per target', async () => {
    const repos = createMemoryRepositories();
    const p = aimPoint(parseSegment('T20')!);
    // 40 darts aimed at T20 (stored aim), all about 6 mm low.
    const events = Array.from({ length: 40 }, (_, i) => ({ type: 'dart', hit: 'S20', aim: 'T20', at: { x: p.x + ((i % 5) - 2), y: p.y - 6 + ((i % 3) - 1) } }));
    await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.save({
      id: 'atc', modeId: 'around-the-clock', config: { ring: 'treble', includeBull: false }, events,
      createdAt: Date.now(), updatedAt: Date.now(), finished: false, summary: null,
    });
    const { user } = setup(repos);
    await go('insights');
    const throwCard = await screen.findByRole('region', { name: 'Your throw' }, { timeout: 5000 });
    expect(within(throwCard).getByText('6 mm low')).toBeInTheDocument();
    await user.selectOptions(within(throwCard).getByRole('combobox', { name: 'Target' }), 'T20');
    expect(within(throwCard).getAllByTestId('landing')).toHaveLength(40);
  });

  it('zooms in on the first tap and takes the exact spot from the second', async () => {
    const repos = createMemoryRepositories();
    const settings = scopeToProfile(repos, DEFAULT_PROFILE_ID).settings;
    await settings.save({ ...(await settings.load()), dartInput: 'board', boardZoom: 'on' });
    const { user } = setup(repos);
    await startX01(user, 501);
    const board = await screen.findByRole('group', { name: 'Dartboard' });
    // First tap: the board zooms in on that spot; nothing is entered yet.
    await user.click(within(board).getByRole('button', { name: 'T20' }));
    expect(screen.getByRole('status', { name: 'Zoomed' })).toBeInTheDocument();
    expect(screen.getByLabelText('You: 501 left')).toBeInTheDocument();
    // Cancel goes back without a dart.
    await user.click(screen.getByRole('button', { name: 'Cancel zoom' }));
    expect(screen.queryByRole('status', { name: 'Zoomed' })).toBeNull();
    // Second tap on the zoomed board enters the dart.
    await user.click(within(board).getByRole('button', { name: 'T20' }));
    await user.click(within(board).getByRole('button', { name: 'S20' }));
    expect(await screen.findByLabelText('You: 481 left')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Zoomed' })).toBeNull();
    // The zoom can be switched off next to the input choice.
    await user.click(screen.getByRole('checkbox', { name: 'Zoom to tap' }));
    expect((await settings.load()).boardZoom).toBe('off');
    await user.click(within(board).getByRole('button', { name: 'T20' }));
    expect(await screen.findByLabelText('You: 421 left')).toBeInTheDocument();
  });

  it('lets you say what you aimed at in X01 and shows what your choices cost after the game', async () => {
    const { user, repos } = setup();
    await startX01(user, 32);
    // The suggested aim is the default for each dart. It shows once, in the hint, with the aim row in the same box.
    const aimRow = await screen.findByRole('group', { name: 'Aimed at' });
    const hint = screen.getByRole('status', { name: 'Hint' });
    expect(await within(hint).findByText('D16', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(hint.parentElement).toBe(aimRow.parentElement);
    expect(within(aimRow).queryByText('D16')).not.toBeInTheDocument();
    expect(within(aimRow).getByText('Went for something else?')).toBeInTheDocument();
    // You went for S20 instead: pick it, then enter where the dart landed.
    await user.click(within(aimRow).getByRole('button', { name: 'Change aim' }));
    expect(screen.getByRole('status', { name: 'Pick your aim' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'S20' }));
    expect(within(aimRow).getByText('S20')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'S16' }));
    expect(await screen.findByLabelText('You: 16 left')).toBeInTheDocument();
    // Next dart: back to the suggestion (D8), with your last own aim one tap away.
    expect(await within(screen.getByRole('status', { name: 'Hint' })).findByText('D8', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Aimed at' })).getByRole('button', { name: 'Aim S20' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Double' }));
    await user.click(screen.getByRole('button', { name: 'D8' }));
    expect(await screen.findByRole('heading', { name: 'You win!' })).toBeInTheDocument();
    const [s] = await repos.sessions.list();
    expect(s!.events).toMatchObject([{ hit: 'S16', aim: 'S20', ownAim: true }, { hit: 'D8', aim: 'D8' }]);
    const choices = await screen.findByRole('region', { name: 'Your choices' }, { timeout: 5000 });
    expect(within(choices).getByText(/1 of 2 darts/)).toBeInTheDocument();
    expect(within(choices).getByRole('row', { name: /S20.*D16/ })).toBeInTheDocument();
  });
});

