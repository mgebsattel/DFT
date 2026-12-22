/** Phase 26 – where to aim map in the app. */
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

describe('Phase 26 – where to aim map', () => {
  it('shows the best spot for points and for a finish, in words and a table', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('stats');
    await user.click(await screen.findByRole('link', { name: /Where to aim/ }));
    expect(await screen.findByRole('img', { name: /Where to aim map/ })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Best spot' })).toHaveTextContent(/per dart/);
    expect(within(screen.getByRole('table', { name: 'Best targets' })).getAllByRole('row').length).toBeGreaterThan(3);
    await user.click(screen.getByRole('radio', { name: 'Finish' }));
    const score = screen.getByRole('textbox', { name: 'Score' });
    await user.clear(score);
    await user.type(score, '32');
    await user.click(screen.getByRole('radio', { name: '1 dart' }));
    expect(screen.getByRole('status', { name: 'Best spot' })).toHaveTextContent(/D16/);
    expect(screen.getByRole('status', { name: 'Best spot' })).toHaveTextContent(/to check out/);
  });
});
