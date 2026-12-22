/** Phase 29 – camera input in the app, with the simulated scorer. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryRepositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

const config = { startScore: 501, inRule: 'straight', outRule: 'double', players: ['You'], legsToWinSet: 1, setsToWin: 1, hints: false };

async function setup() {
  const repos = createMemoryRepositories();
  const user = userEvent.setup();
  render(<App repos={repos} />);
  const t = Date.now();
  await repos.sessions.save({ id: 'g1', modeId: 'x01', config, events: [], createdAt: t, updatedAt: t, finished: false, summary: null });
  return { repos, user };
}

describe('Phase 29 – camera input', () => {
  it('connects the simulated scorer and records its darts with their positions', async () => {
    const { repos, user } = await setup();
    await go('camera');
    await user.click(await screen.findByRole('radio', { name: /Simulated/ }));
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('status', { name: 'Scorer' })).toHaveTextContent(/Connected · Simulated scorer/);

    await go('game/g1');
    await user.click(await screen.findByRole('radio', { name: 'Camera' }));
    const camera = screen.getByRole('region', { name: 'Camera' });
    expect(within(camera).getByRole('status', { name: 'Scorer' })).toHaveTextContent(/Connected/);
    await user.click(within(camera).getByRole('button', { name: 'Throw a dart' }));
    expect(await screen.findByText(/You · dart 2/)).toBeInTheDocument();
    await waitFor(async () => {
      const s = await repos.sessions.get('g1');
      const e = s!.events[0] as { hit: string; at?: { x: number; y: number } };
      expect(e.at).toBeDefined();
    });
  });

  it('corrects a misread dart and fills in a dart the cameras never saw', async () => {
    const { repos, user } = await setup();
    await go('camera');
    await user.click(await screen.findByRole('radio', { name: /Simulated/ }));
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    await go('game/g1');
    await user.click(await screen.findByRole('radio', { name: 'Camera' }));
    const camera = screen.getByRole('region', { name: 'Camera' });
    await user.click(within(camera).getByRole('button', { name: 'Throw a dart' }));
    await user.click(within(camera).getByRole('button', { name: 'Throw a dart' }));
    expect(await screen.findByText(/You · dart 3/)).toBeInTheDocument();

    // The second dart was read wrong: put in what it really was.
    await user.click(within(camera).getByRole('button', { name: 'Correct last dart' }));
    await user.click(within(camera).getByRole('button', { name: 'Treble' }));
    await user.click(within(camera).getByRole('button', { name: 'T19' }));
    await waitFor(async () => {
      const s = await repos.sessions.get('g1');
      const darts = s!.events.filter((e) => (e as { type: string }).type === 'dart') as { hit: string; at?: unknown }[];
      expect(darts.map((d) => d.hit).at(-1)).toBe('T19');
      expect(darts.at(-1)!.at).toBeUndefined();
    });
    expect(screen.getByText(/You · dart 3/)).toBeInTheDocument();
    expect(within(camera).queryByRole('button', { name: 'T19' })).not.toBeInTheDocument();

    // Darts pulled out after two: the third bounced out or missed the board.
    await user.click(within(camera).getByRole('button', { name: 'Pull darts out' }));
    expect(within(camera).getByText(/Only 2 darts seen/)).toBeInTheDocument();
    await user.click(within(camera).getByRole('button', { name: 'Add a miss' }));
    expect(await screen.findByText(/You · dart 1/)).toBeInTheDocument();
    expect(within(camera).queryByText(/Only 2 darts seen/)).not.toBeInTheDocument();
  });

  it('holds new darts until you say what happened to the unseen ones', async () => {
    const { user } = await setup();
    await go('camera');
    await user.click(await screen.findByRole('radio', { name: /Simulated/ }));
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    await go('game/g1');
    await user.click(await screen.findByRole('radio', { name: 'Camera' }));
    const camera = screen.getByRole('region', { name: 'Camera' });
    await user.click(within(camera).getByRole('button', { name: 'Throw a dart' }));
    await user.click(within(camera).getByRole('button', { name: 'Throw a dart' }));
    await user.click(within(camera).getByRole('button', { name: 'Pull darts out' }));
    // The next visit starts before the question is answered: its dart waits.
    await user.click(within(camera).getByRole('button', { name: 'Throw a dart' }));
    expect(within(camera).getByText(/1 new dart waits for your answer/)).toBeInTheDocument();
    expect(screen.getByText(/You · dart 3/)).toBeInTheDocument();
    await user.click(within(camera).getByRole('button', { name: 'Add a miss' }));
    expect(await screen.findByText(/You · dart 2/)).toBeInTheDocument();
  });

  it('points to the camera page while no scorer is connected', async () => {
    const { user } = await setup();
    await go('game/g1');
    await user.click(await screen.findByRole('radio', { name: 'Camera' }));
    const camera = screen.getByRole('region', { name: 'Camera' });
    expect(within(camera).getByRole('status', { name: 'Scorer' })).toHaveTextContent(/Not connected/);
    expect(within(camera).getByRole('link', { name: 'Set up camera' })).toHaveAttribute('href', '#/camera');
    expect(within(camera).queryByRole('button', { name: 'Throw a dart' })).not.toBeInTheDocument();
  });

  it('warns before connecting to an address the browser will not reach', async () => {
    await setup();
    const user = userEvent.setup();
    await go('camera');
    await user.click(await screen.findByRole('radio', { name: /network/i }));
    const field = screen.getByRole('textbox', { name: 'Scorer address' });
    await user.clear(field);
    await user.type(field, 'http://pi.local:8765');
    expect(screen.getByRole('alert')).toHaveTextContent(/ws:\/\/ or wss:\/\//);
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
  });
});
