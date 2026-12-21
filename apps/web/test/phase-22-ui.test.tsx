/** Phase 22 – your board in the app. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { T, aimPoint, label, segmentAt } from '@dft/core';
import { createMemoryRepositories } from '@dft/storage';
import { DEFAULT_DRILL_CONFIG } from '@dft/modes';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

describe('Phase 22 – your board', () => {
  it('shows each target\'s spread and average miss, and filters', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    const p = aimPoint(T(20));
    // 40 darts at T20, all a little low and to the left.
    const events = Array.from({ length: 40 }, (_, i) => {
      const x = p.x - 6 + ((i * 7) % 9) - 4, y = p.y - 8 + ((i * 5) % 11) - 5;
      return { type: 'dart', hit: label(segmentAt(x, y)), aim: 'T20', at: { x, y } };
    });
    await repos.sessions.save({ id: 's', modeId: 'scoring', config: { aim: 'T20', rounds: null }, events, createdAt: Date.now(), updatedAt: Date.now(), finished: true, summary: null });
    // A checkout drill entered on the pad: no board positions.
    await repos.sessions.save({ id: 'd', modeId: 'checkout-drill', config: { ...DEFAULT_DRILL_CONFIG, style: 'board' }, events: [{ type: 'dart', hit: 'S20' }], createdAt: Date.now(), updatedAt: Date.now(), finished: false, summary: null });
    await go('stats');
    await user.click(await screen.findByRole('link', { name: /Your board/ }));
    const board = await screen.findByRole('region', { name: 'Your board' });
    expect(within(board).getByText(/T20: you land .*low.*left/)).toBeInTheDocument();
    expect(board.querySelectorAll('.spread-ellipse').length).toBe(1);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'T20');
    expect(board.querySelectorAll('[data-testid="landing"]').length).toBe(40);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Mode' }), 'checkout-drill');
    expect(await within(board).findByText(/No darts entered on the board/)).toBeInTheDocument();
  });
});
