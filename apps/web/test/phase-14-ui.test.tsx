/** Phase 14 – Around the Clock variants in the app. */
import { act, render, screen } from '@testing-library/react';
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

describe('Phase 14 – Around the Clock variants', () => {
  it('jump by value with 3 bulls: shows where each ring takes you and the bull count', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('play/around-the-clock');
    await user.click(await screen.findByRole('radio', { name: /Jump by value/ }));
    const bulls = screen.getByRole('spinbutton', { name: 'Bulls to finish' });
    await user.clear(bulls);
    await user.type(bulls, '3');
    await user.click(screen.getByRole('button', { name: 'Start' }));

    expect(await screen.findByLabelText('Target')).toHaveTextContent('1');
    expect(screen.getByLabelText('Jumps')).toHaveTextContent(/Single → 2.*Double → 3.*Treble → 4/);
    const dart = async (seg: string) => {
      if (seg[0] === 'T') await user.click(await screen.findByRole('button', { name: 'Treble' }));
      if (seg[0] === 'D') await user.click(await screen.findByRole('button', { name: 'Double' }));
      await user.click(await screen.findByRole('button', { name: seg }));
    };
    await dart('T1'); await dart('T4'); await dart('D13');
    expect(screen.getByLabelText('Target')).toHaveTextContent(/Bull/);
    await dart('Bull');
    expect(screen.getByLabelText('Bulls')).toHaveTextContent('2 of 3');
    await dart('25');
    expect(await screen.findByRole('heading', { name: /Done in 5 darts/ })).toBeInTheDocument();
  });
});
