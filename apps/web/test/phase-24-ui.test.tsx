/** Phase 24 – session curve in the app. */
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

describe('Phase 24 – session curve', () => {
  it('shows the curve by darts into a sitting, with tiredness and a suggested length in words', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    const now = Date.now();
    for (let s = 0; s < 6; s++) {
      const start = now - (s + 1) * 86_400_000;
      const events = Array.from({ length: 100 }, (_, k) => ({ type: 'dart', hit: (k < 60 ? k % 2 === 0 : k % 10 === 0) ? 'T20' : 'S20', aim: 'T20' }));
      await repos.sessions.save({ id: `s${s}`, modeId: 'scoring', config: { aim: 'T20', rounds: null }, events, createdAt: start, updatedAt: start + 100 * 12_000, finished: true, summary: null });
    }
    await go('stats');
    await user.click(await screen.findByRole('link', { name: /Session curve/ }));
    const table = await screen.findByRole('table', { name: 'Session curve' });
    expect(within(table).getByRole('row', { name: /31–60/ })).toHaveTextContent('50%');
    expect(within(table).getByRole('row', { name: /61–100/ })).toHaveTextContent('10%');
    expect(screen.getByText(/drop after about 60 darts/i)).toBeInTheDocument();
    expect(screen.getByText(/about 12 minutes/i)).toBeInTheDocument();
  });
});
