/** Phase 28 – your X01 legs in the app. */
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

const config = (start: number) => ({ startScore: start, inRule: 'straight', outRule: 'double', players: ['You'], legsToWinSet: 1, setsToWin: 1, hints: false });
const darts = (hits: string[]) => hits.map((hit) => ({ type: 'dart', hit }));
const V45 = ['S20', 'S20', 'S5'];
const V100 = ['T20', 'S20', 'S20'];

describe('Phase 28 – your legs', () => {
  it('shows first 9 against the rest of the leg, and darts at the double per leg', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    const now = Date.now();
    for (let i = 0; i < 12; i++) {
      const t = now - (i + 1) * 86_400_000;
      // A slow start: 45s in the first 9, 100s after.
      await repos.sessions.save({ id: `a${i}`, modeId: 'x01', config: config(701), events: darts([...V45, ...V45, ...V45, ...V100, ...V100]), createdAt: t, updatedAt: t, finished: false, summary: null });
      // A finish at 40: two darts at the double.
      await repos.sessions.save({ id: `d${i}`, modeId: 'x01', config: config(40), events: darts(['MISS', 'D20']), createdAt: t, updatedAt: t, finished: true, summary: null });
    }
    await go('stats');
    await user.click(await screen.findByRole('link', { name: /Your legs/ }));
    const first9 = await screen.findByRole('region', { name: 'First 9' });
    expect(within(first9).getByText(/need time to settle/i)).toBeInTheDocument();
    expect(within(first9).getByRole('table', { name: 'First 9 against the rest' })).toHaveTextContent('45.0');
    const doubles = screen.getByRole('region', { name: 'Darts at the double' });
    expect(within(doubles).getByText(/2\.0 darts at the double per leg/i)).toBeInTheDocument();
    expect(within(within(doubles).getByRole('table', { name: 'Darts at the double per leg' })).getByRole('row', { name: /^2 / })).toHaveTextContent('100%');
  });
});
