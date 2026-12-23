/** Phase 36 – your own aim in every board mode, and X01, 121 and duels in the stats pages. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, checkoutDrill, finishDuel, oneTwentyOne, setupDrill, x01 } from '@dft/modes';
import { createMemoryRepositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
const SLOW = { timeout: 6000 };
const record = (modeId: string, config: unknown, events: unknown[] = [], id = 'g'): SessionRecord =>
  ({ id, modeId, config, events, createdAt: Date.now(), updatedAt: Date.now(), finished: events.length > 0, summary: null }) as SessionRecord;

async function open(path: string, modeId: string, config: unknown) {
  const repos = createMemoryRepositories();
  await repos.sessions.save(record(modeId, config));
  render(<App repos={repos} />);
  await go(`${path}/g`);
  return { user: userEvent.setup(), events: async () => (await repos.sessions.get('g'))!.events };
}

describe('Phase 36 – your own aim in every board mode', () => {
  it.each([
    ['the checkout trainer', 'session', checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, seed: 1, style: 'board', rounds: 5, source: { kind: 'fixed', score: 81 } }],
    ['the 121 ladder', 'game', oneTwentyOne.id, oneTwentyOne.defaultConfig],
    ['the finish duel', 'game', finishDuel.id, { ...finishDuel.defaultConfig, min: 81, max: 81, seed: 7 }],
    ['the set-up trainer', 'setup', setupDrill.id, { ...DEFAULT_SETUP_CONFIG, seed: 1, style: 'board' }],
  ])('in %s: change it for one dart, then the plan is assumed again', async (_, path, modeId, config) => {
    const { user, events } = await open(path, modeId, config);
    const row = await screen.findByRole('group', { name: 'Aimed at' }, SLOW);
    expect(row).toHaveTextContent('Went for something else?');
    await user.click(within(row).getByRole('button', { name: 'Change aim' }));
    expect(screen.getByRole('status', { name: 'Pick your aim' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'S7' }));
    expect(await events()).toEqual([]); // the tap named the aim, no dart was thrown
    expect(within(row).getByText('S7')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'S1' }));
    await waitFor(async () => expect(await events()).toMatchObject([{ hit: 'S1', aim: 'S7', ownAim: true }]));
    await user.click(await screen.findByRole('button', { name: 'S1' }));
    await waitFor(async () => expect(await events()).toHaveLength(2));
    const second = (await events())[1] as { aim: string; ownAim?: boolean };
    expect(second.aim).not.toBe('S7');
    expect(second.ownAim).toBeUndefined();
  }, 20000);

  it('does not give the hidden plan away in the checkout trainer', async () => {
    const { user } = await open('session', checkoutDrill.id, { ...DEFAULT_DRILL_CONFIG, seed: 1, style: 'board', rounds: 5, source: { kind: 'fixed', score: 40 } });
    await user.click(await screen.findByRole('button', { name: 'Hide' }));
    const row = screen.getByRole('group', { name: 'Aimed at' });
    await user.click(within(row).getByRole('button', { name: 'Change aim' }));
    await user.click(screen.getByRole('button', { name: 'S7' }));
    expect(within(row).queryByText(/D20/)).not.toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Use the plan' })).toBeInTheDocument();
  });

  it('undo takes back an aim you had set', async () => {
    const { user } = await open('game', oneTwentyOne.id, oneTwentyOne.defaultConfig);
    await user.click(await screen.findByRole('button', { name: 'S1' }));
    await user.click(screen.getByRole('button', { name: 'Change aim' }));
    await user.click(screen.getByRole('button', { name: 'S7' }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByLabelText('Remaining')).toHaveTextContent('121');
    expect(screen.getByRole('group', { name: 'Aimed at' })).toHaveTextContent('Went for something else?');
  });
});

describe('Phase 36 – your games in the stats pages', () => {
  const miss = (n: number) => Array.from({ length: n * 3 }, () => ({ type: 'dart', hit: 'Miss' }));

  it('Your finishes counts X01 without a single checkout drill, and drills from it', async () => {
    const repos = createMemoryRepositories();
    await repos.sessions.save(record(x01.id, { ...DEFAULT_X01_CONFIG, hints: false, startScore: 40 }, miss(6)));
    render(<App repos={repos} />);
    await go('stats');
    const weakest = await screen.findByRole('region', { name: 'Weakest finishes' }, SLOW);
    expect(within(weakest).getAllByRole('listitem')[0]).toHaveTextContent(/40.*0\/6/);
    await userEvent.setup().click(within(weakest).getByRole('button', { name: /Train weakest finishes/ }));
    expect(await screen.findByLabelText('Remaining', {}, SLOW)).toHaveTextContent('40');
  });

  it('Trends, Compare and Visits show X01 scoring apart from the scoring trainer', async () => {
    const repos = createMemoryRepositories();
    await repos.sessions.save(record(x01.id, { ...DEFAULT_X01_CONFIG, hints: false, startScore: 1001 }, Array.from({ length: 12 }, () => ({ type: 'visit', total: 60 }))));
    render(<App repos={repos} />);
    await go('trends');
    expect(await screen.findByRole('img', { name: /^X01 scoring: 60\.0/ }, SLOW)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Scoring average: no data/ })).toBeInTheDocument();
    await go('compare');
    expect(await screen.findByRole('row', { name: /X01 scoring/ }, SLOW)).toHaveTextContent('60.0');
    await go('visits');
    const card = await screen.findByRole('region', { name: 'Your X01 scoring visits' }, SLOW);
    expect(card).toHaveTextContent('12 visits');
  });
});
