/** Phase 30 – the X01 leg timeline on the end-of-game screen (also opened from History). */
import { act, render, screen, within } from '@testing-library/react';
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

const config = (o: Record<string, unknown> = {}) => ({
  startScore: 101, inRule: 'straight', outRule: 'double', players: ['You', 'Computer'], legsToWinSet: 2, setsToWin: 1, hints: false,
  bots: { 1: 30 }, seed: 1, ...o,
});
const you = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit }));
const bot = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit, bot: true }));

describe('Phase 30 – leg timeline', () => {
  it('shows the score left after every visit of each leg, with who led', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    const now = Date.now();
    await repos.sessions.save({
      id: 'g1', modeId: 'x01', config: config(), createdAt: now, updatedAt: now, finished: true, summary: null,
      events: [
        // Leg 1, you throw first: 62 → 39, the computer 60 → 41, you check out 39.
        ...you('T20', 'S1', 'S1'), ...bot('S20', 'S20', 'S20'), ...you('S19', 'D10'),
        // Leg 2, the computer throws first: 60 → 41, you 62 → 39, the computer busts, you check out 39.
        ...bot('S20', 'S20', 'S20'), ...you('T20', 'S1', 'S1'), ...bot('S20', 'S20'), ...you('S19', 'D10'),
      ],
    });
    await go('game/g1');
    const card = await screen.findByRole('region', { name: 'Leg timeline' });
    const legs = within(card).getByRole('radiogroup', { name: 'Leg' });
    expect(within(legs).getByRole('radio', { name: 'Leg 2' })).toHaveAttribute('aria-checked', 'true');
    expect(within(card).getByText(/Computer threw first/)).toBeInTheDocument();
    expect(within(card).getByText(/You checked out 39 in 5 darts/)).toBeInTheDocument();
    expect(within(card).getByRole('img', { name: /Leg 2/ })).toBeInTheDocument();
    const table = within(card).getByRole('table', { name: 'Leg 2 visit by visit' });
    expect(within(table).getByRole('row', { name: /^1 / })).toHaveTextContent(/62 → 39.*60 → 41/);
    expect(within(table).getByRole('row', { name: /^2 / })).toHaveTextContent(/39 out.*Bust → 41/);

    await user.click(within(legs).getByRole('radio', { name: 'Leg 1' }));
    expect(within(card).getByText(/You threw first/)).toBeInTheDocument();
    expect(within(card).getByRole('table', { name: 'Leg 1 visit by visit' })).toBeInTheDocument();
  });

  it('has no leg picker for a one-leg game, and no lead line on your own', async () => {
    const repos = createMemoryRepositories();
    render(<App repos={repos} />);
    const now = Date.now();
    await repos.sessions.save({
      id: 'g2', modeId: 'x01', config: config({ players: ['You'], legsToWinSet: 1, bots: undefined }), createdAt: now, updatedAt: now, finished: true, summary: null,
      events: [...you('T20', 'S1', 'S1'), ...you('S19', 'D10')],
    });
    await go('game/g2');
    const card = await screen.findByRole('region', { name: 'Leg timeline' });
    expect(within(card).queryByRole('radiogroup', { name: 'Leg' })).not.toBeInTheDocument();
    expect(within(card).queryByText(/ahead after/)).not.toBeInTheDocument();
    expect(within(card).getByRole('table', { name: 'Leg 1 visit by visit' })).toBeInTheDocument();
  });
});
