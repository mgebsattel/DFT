/** Phase 38 – the same plan panel (route, Why?, If I miss?, change aim) in every mode where you finish at the board. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, checkoutDrill, finishDuel, oneTwentyOne, setupDrill, x01 } from '@dft/modes';
import { createMemoryRepositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

const SLOW = { timeout: 8000 };
async function open(modeId: string, config: unknown, events: unknown[] = [], page = 'game', settings: object = {}) {
  const repos = createMemoryRepositories();
  await repos.settings.update(settings);
  await repos.sessions.save({ id: 's1', modeId, config, events, createdAt: 1, updatedAt: 1, finished: false, summary: null } as unknown as SessionRecord);
  render(<App repos={repos} />);
  await act(async () => {
    window.location.hash = `/${page}/s1`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  return { user: userEvent.setup(), repos };
}
const hint = () => screen.getByRole('status', { name: 'Hint' });
const planned = async () => { await waitFor(() => expect(hint().querySelector('.chips')).not.toBeNull(), SLOW); return hint().querySelector('.chips')!.getAttribute('aria-label'); };
const x01Config = (o: object = {}) => ({ ...DEFAULT_X01_CONFIG, startScore: 81, ...o });

describe('Phase 38 – X01', () => {
  it('Why? and If I miss? open in the game, and close with the next dart', async () => {
    const { user } = await open(x01.id, x01Config());
    expect(await planned()).toBe('T19 D12');
    await user.click(screen.getByRole('button', { name: 'Why?' }));
    expect(within(await screen.findByRole('region', { name: 'Route explanation' })).getByText(/Why T19 D12 over/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'If I miss?' }));
    expect(await screen.findByRole('region', { name: 'Decision tree' }, SLOW)).toBeInTheDocument();
    expect(window.location.hash).toBe('#/game/s1');
    await user.click(screen.getByRole('button', { name: 'S19' }));
    expect(await screen.findByLabelText('You: 62 left')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Route explanation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Decision tree' })).not.toBeInTheDocument();
  }, 15000);

  it('above a finish, Why? explains the very plan on screen; there is nothing to miss a checkout with', async () => {
    const { user } = await open(x01.id, x01Config({ startScore: 200, throwSigma: 17 }));
    const route = await planned();
    expect(screen.queryByRole('button', { name: 'If I miss?' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why?' }));
    const why = await screen.findByRole('region', { name: 'Setup advice' });
    expect(why.querySelector('.chips')).toHaveAttribute('aria-label', route);
    expect(why).toHaveTextContent(/visits on average/);
  }, 15000);

  it('no hints: no plan and no way to open it, but you can still name your aim', async () => {
    await open(x01.id, x01Config({ hints: false }));
    expect(await screen.findByRole('button', { name: 'Change aim' }, SLOW)).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Hint' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Why?' })).not.toBeInTheDocument();
  });

  it('not in yet: says so, with nothing to explain', async () => {
    await open(x01.id, x01Config({ inRule: 'double' }));
    expect(await screen.findByText('Get in: hit a double')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Why?' })).not.toBeInTheDocument();
  });
});

describe('Phase 38 – the other modes', () => {
  const drill = { ...DEFAULT_DRILL_CONFIG, style: 'board', seed: 1, source: { kind: 'fixed', score: 81 } };
  it.each([
    ['121', oneTwentyOne.id, { ...oneTwentyOne.defaultConfig, start: 81 }, 'game'],
    ['the duel', finishDuel.id, { ...finishDuel.defaultConfig, min: 81, max: 81 }, 'game'],
    ['the checkout trainer', checkoutDrill.id, drill, 'session'],
  ])('%s: the same panel', async (_, mode, config, page) => {
    const { user } = await open(mode, config, [], page);
    await screen.findByRole('status', { name: 'Hint' }, SLOW);
    expect(await planned()).toBe('T19 D12');
    expect(hint()).toHaveTextContent(/^Checkout/);
    expect(hint().parentElement).toBe(screen.getByRole('group', { name: 'Aimed at' }).parentElement);
    await user.click(screen.getByRole('button', { name: 'Why?' }));
    expect(await screen.findByRole('region', { name: 'Route explanation' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'If I miss?' }));
    expect(await screen.findByRole('region', { name: 'Decision tree' }, SLOW)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'S19' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Decision tree' })).not.toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Route explanation' })).not.toBeInTheDocument();
  }, 15000);

  it('the set-up trainer: the advice it grades with', async () => {
    const { user } = await open(setupDrill.id, { ...DEFAULT_SETUP_CONFIG, style: 'board', scores: [200] }, [], 'setup');
    await screen.findByRole('status', { name: 'Hint' });
    const route = await planned();
    await user.click(screen.getByRole('button', { name: 'Why?' }));
    expect((await screen.findByRole('region', { name: 'Setup advice' })).querySelector('.chips')).toHaveAttribute('aria-label', route);
  });

  it('the checkout trainer with no finish left: a good leave, explained, and stored as your aim', async () => {
    const { user, repos } = await open(checkoutDrill.id, { ...drill, source: { kind: 'fixed', score: 100 } }, [{ type: 'dart', hit: 'Miss' }, { type: 'dart', hit: 'Miss' }], 'session');
    await screen.findByRole('status', { name: 'Hint' });
    const route = await planned();
    await user.click(screen.getByRole('button', { name: 'Why?' }));
    expect(await screen.findByRole('region', { name: 'Setup advice' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'S5' }));
    await waitFor(async () => expect((await repos.sessions.get('s1'))!.events.at(-1)).toMatchObject({ hit: 'S5', aim: route }));
  });

  it.each([
    ['checkout trainer', checkoutDrill.id, drill, 'session', 'Route explanation'],
    ['set-up trainer', setupDrill.id, { ...DEFAULT_SETUP_CONFIG, style: 'board', scores: [200] }, 'setup', 'Setup advice'],
  ])('%s: an explanation closed by a dart stays closed after an undo', async (_, mode, config, page, region) => {
    const { user } = await open(mode, config, [], page);
    await user.click(await screen.findByRole('button', { name: 'Why?' }));
    expect(await screen.findByRole('region', { name: region })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'S1' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument());
    expect(screen.queryByRole('region', { name: region })).not.toBeInTheDocument();
  });

  it('the checkout trainer with the plan hidden and no finish left: no aim is stored that you never saw', async () => {
    const { user, repos } = await open(checkoutDrill.id, { ...drill, source: { kind: 'fixed', score: 100 } }, [{ type: 'dart', hit: 'Miss' }, { type: 'dart', hit: 'Miss' }], 'session', { showPlan: false });
    await screen.findByText('Plan hidden');
    await user.click(screen.getByRole('button', { name: 'S5' }));
    await waitFor(async () => expect((await repos.sessions.get('s1'))!.events).toHaveLength(3));
    expect((await repos.sessions.get('s1'))!.events.at(-1)).not.toHaveProperty('aim');
  });

  it('a hidden plan stays hidden: neither the route nor its leave shows until you ask', async () => {
    await open(checkoutDrill.id, drill, [], 'session', { showPlan: false });
    expect(await screen.findByText('Plan hidden')).toBeInTheDocument();
    expect(hint().querySelector('.chips')).toBeNull();
    expect(hint()).not.toHaveTextContent(/Checkout|T19/);
  });
});
