/** Phase 27 – heatmap of where your darts land, in the app (Your board). */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { T, aimPoint, label, segmentAt } from '@dft/core';
import { createMemoryRepositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

describe('Phase 27 – heatmap of where your darts land', () => {
  it('switches Your board to a heatmap with the hot spot and the beds you land in', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    const p = aimPoint(T(20));
    // 40 darts at T20: 30 land in the single above, 10 in the treble.
    const events = Array.from({ length: 40 }, (_, i) => {
      const x = p.x + ((i * 3) % 7) - 3, y = i < 30 ? 130 + (i % 5) : p.y;
      return { type: 'dart', hit: label(segmentAt(x, y)), aim: 'T20', at: { x, y } };
    });
    await repos.sessions.save({ id: 's', modeId: 'scoring', config: { aim: 'T20', rounds: null }, events, createdAt: Date.now(), updatedAt: Date.now(), finished: true, summary: null });
    await go('board');
    await user.click(await screen.findByRole('radio', { name: 'Heatmap' }));
    const board = screen.getByRole('region', { name: 'Your board' });
    expect(within(board).getByRole('img', { name: /Heatmap of 40 darts/ })).toBeInTheDocument();
    expect(within(board).getByText((_, el) => el?.tagName === 'P' && /Hot spot: S20/.test(el.textContent ?? ''))).toBeInTheDocument();
    const beds = screen.getByRole('table', { name: 'Where your darts land' });
    expect(within(beds).getByRole('row', { name: /S20/ })).toHaveTextContent('75%');
    expect(within(beds).getByRole('row', { name: /T20/ })).toHaveTextContent('25%');
  });
});
