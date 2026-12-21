/** Phase 23 – visit and dart breakdown in the app. */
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

describe('Phase 23 – visit and dart breakdown', () => {
  it('shows the visit bands and the darts of a visit with a verdict in words', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    const events = Array.from({ length: 60 }, (_, i) => [i < 30 ? 'T20' : 'S20', 'S20', i < 6 ? 'T20' : 'S20'])
      .flat().map((hit) => ({ type: 'dart', hit, aim: 'T20' }));
    await repos.sessions.save({ id: 's', modeId: 'scoring', config: { aim: 'T20', rounds: null }, events, createdAt: Date.now(), updatedAt: Date.now(), finished: true, summary: null });
    await go('stats');
    await user.click(await screen.findByRole('link', { name: /Visits and darts/ }));
    const bands = await screen.findByRole('table', { name: 'Visit scores' });
    expect(within(bands).getByRole('row', { name: /60–99/ })).toHaveTextContent('50%'); // 30 of 60 visits score 60
    const darts = screen.getByRole('table', { name: 'Darts of a visit' });
    expect(within(darts).getByRole('row', { name: /3rd dart/ })).toHaveTextContent('10%');
    expect(screen.getByText(/third dart fades/i)).toBeInTheDocument();
  });
});
