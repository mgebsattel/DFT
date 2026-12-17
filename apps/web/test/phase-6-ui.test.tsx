/** Phase 6 – whole legs and real scatter in the app. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, checkoutDrill, type CheckoutDrillConfig, type DrillEvent, type X01Event } from '@dft/modes';
import { S, aimPoint, label, parseSegment } from '@dft/core';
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
async function pad(user: User, aim: string) {
  if (aim[0] === 'T') await user.click(await screen.findByRole('button', { name: 'Treble' }));
  if (aim[0] === 'D') await user.click(await screen.findByRole('button', { name: 'Double' }));
  await user.click(await screen.findByRole('button', { name: aim }));
}

async function startX01(user: User, start: number, opponent?: string) {
  await go('play/x01');
  const field = await screen.findByLabelText('Start score');
  await user.clear(field);
  await user.type(field, String(start));
  if (opponent) await user.click(screen.getByRole('radio', { name: opponent }));
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByRole('region', { name: 'Scores' });
}

describe('Phase 6 – whole legs and real scatter in the app', () => {
  it('enters darts on a dartboard and records where they landed', async () => {
    const { user, repos } = setup();
    await startX01(user, 501);
    await user.click(screen.getByRole('radio', { name: 'Board' }));
    const board = await screen.findByRole('group', { name: 'Dartboard' });
    await user.click(within(board).getByRole('button', { name: 'T20' }));
    expect(await screen.findByLabelText('You: 441 left')).toBeInTheDocument();
    const [s] = await repos.sessions.list();
    const ev = s!.events[0] as Extract<X01Event, { type: 'dart' }>;
    expect(ev.hit).toBe('T20');
    expect(ev.at).toBeDefined();
    // The input choice is remembered.
    expect((await repos.settings.load()).dartInput).toBe('board');
  });

  it('plays X01 against the computer; undo takes back its darts with yours', async () => {
    const { user, repos } = setup();
    await startX01(user, 501, 'Club');
    for (const d of ['S20', 'S20', 'S20']) await pad(user, d);
    // The computer throws its visit on its own, then it's your turn again.
    await waitFor(() => expect(screen.getByLabelText(/^You: 441 left/).closest('.player')).toHaveClass('on'), { timeout: 5000 });
    const before = (await repos.sessions.list())[0]!.events.length;
    expect(before).toBeGreaterThan(3);
    await pad(user, 'S5');
    expect(await screen.findByLabelText(/^You: 436 left/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByLabelText(/^You: 441 left/)).toBeInTheDocument());
    // The next undo (right after an undo) takes back the computer's visit with your last dart before it.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByLabelText(/^You: 461 left/)).toBeInTheDocument());
    expect(screen.getByLabelText(/^Computer \(Club\): 501 left/)).toBeInTheDocument();
  }, 15000);

  it('refreshes a calibrated skill from dartboard positions when the app opens', async () => {
    const repos = createMemoryRepositories();
    const s = await repos.settings.load();
    await repos.settings.save({ ...s, engine: 'skill', skillSource: 'calibrated', throwSigma: 17, throwSpec: null });
    // 80 board darts at 100 (aimed at the plan: T20, then D20 …), each landing about 4 mm low of the aim.
    const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: null, seed: 3, source: { kind: 'fixed', score: 100 } };
    let state = checkoutDrill.init(config);
    const events: DrillEvent[] = [];
    for (let i = 0; i < 80; i++) {
      const aim = parseSegment(checkoutDrill.plan(state)![0]!)!;
      const p = aimPoint(aim);
      const hit = i % 3 === 0 || aim.number === null ? aim : S(aim.number);
      const e: DrillEvent = { type: 'dart', hit: label(hit), at: { x: p.x + (i % 5) - 2, y: p.y - 4 + ((i % 7) - 3) } };
      events.push(e);
      state = checkoutDrill.apply(state, e);
    }
    await repos.sessions.save({ id: 'b', modeId: 'checkout-drill', config, events, createdAt: 1, updatedAt: 1, finished: false, summary: null });
    setup(repos);
    await waitFor(async () => expect((await repos.settings.load()).throwSpec).not.toBeNull(), { timeout: 5000 });
    const spec = (await repos.settings.load()).throwSpec!;
    expect(spec.by).toBeLessThan(-2);
  });

  it('exports settings and imports them on request', async () => {
    const { user, repos } = setup();
    const s = await repos.settings.load();
    await go('history');
    expect(await screen.findByRole('checkbox', { name: /Include my settings/ })).toBeInTheDocument();
    const bundle = { format: 'dft-export', version: 1, exportedAt: 1, sessions: [], settings: { ...s, favouriteDoubles: [8] } };
    await user.click(screen.getByRole('checkbox', { name: /Also replace my settings/ }));
    await user.upload(screen.getByLabelText('Import'), new File([JSON.stringify(bundle)], 'dft.json', { type: 'application/json' }));
    await waitFor(async () => expect((await repos.settings.load()).favouriteDoubles).toEqual([8]));
    expect(screen.getByRole('status')).toHaveTextContent(/settings/);
  });
});
