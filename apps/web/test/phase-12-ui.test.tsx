/** Phase 12 – the scoring trainer in the app. */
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

describe('Phase 12 – scoring trainer', () => {
  it('shows where to aim for your scatter, plays visits with an aim you can switch, and sums up', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('play/scoring');
    const advice = await screen.findByRole('region', { name: 'Where to aim' });
    expect(advice).toHaveTextContent(/per visit/);
    // Starts on what scores most for this scatter (default 17 mm: T19); here we pick T20 ourselves.
    expect(screen.getByRole('radio', { name: 'T19' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('radio', { name: 'T20' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));

    const aims = await screen.findByRole('group', { name: 'Aim' });
    expect(within(aims).getByRole('button', { name: 'Aim T20' })).toHaveAttribute('aria-pressed', 'true');
    const dart = async (seg: string) => {
      if (seg[0] === 'T') await user.click(await screen.findByRole('button', { name: 'Treble' }));
      await user.click(await screen.findByRole('button', { name: seg }));
    };
    await dart('T20'); await dart('T20'); await dart('T20');
    expect(screen.getByLabelText('Average')).toHaveTextContent('180');
    await user.click(within(aims).getByRole('button', { name: 'Aim T19' }));
    expect(within(aims).getByRole('button', { name: 'Aim T19' })).toHaveAttribute('aria-pressed', 'true');
    await dart('T19'); await dart('S19'); await dart('S7');
    expect(screen.getByLabelText('Average')).toHaveTextContent('131.5'); // (180 + 83) / 2
    await user.click(screen.getByRole('button', { name: 'End' }));
    const sum = await screen.findByRole('region', { name: 'Summary' });
    expect(within(sum).getByLabelText('180s')).toHaveTextContent('1');
    expect(sum).toHaveTextContent(/T19/);
  });
});
