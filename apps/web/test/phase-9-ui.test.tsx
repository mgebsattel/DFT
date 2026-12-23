/** Phase 9 – 121 in the app. */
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

type User = ReturnType<typeof userEvent.setup>;
async function dart(user: User, aim: string) {
  if (aim[0] === 'T') await user.click(await screen.findByRole('button', { name: 'Treble' }));
  if (aim[0] === 'D') await user.click(await screen.findByRole('button', { name: 'Double' }));
  await user.click(await screen.findByRole('button', { name: aim }));
}

describe('Phase 9 – 121 in the app', () => {
  it('plays the ladder from the Play page: plan, checkout, next target, summary', async () => {
    const user = userEvent.setup();
    render(<App repos={createMemoryRepositories()} />);
    await go('play');
    const finishing = await screen.findByRole('region', { name: 'Finishing' });
    await user.click(within(finishing).getByRole('button', { name: /^121/ }));
    expect(await screen.findByRole('heading', { name: '121' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start' }));

    expect(await screen.findByLabelText('Target')).toHaveTextContent('121');
    expect(screen.getByLabelText('Remaining')).toHaveTextContent('121');
    expect(screen.getByRole('status', { name: 'Hint' })).toHaveTextContent(/^Checkout/);
    await dart(user, 'T20');
    expect(screen.getByLabelText('Remaining')).toHaveTextContent('61');
    await dart(user, 'S11');
    await dart(user, 'Bull');
    expect(await screen.findByLabelText('Target')).toHaveTextContent('122');
    expect(screen.getByRole('status', { name: 'Last target' })).toHaveTextContent(/121 checked out in 3 darts/);

    await user.click(screen.getByRole('button', { name: 'End game' }));
    const summary = await screen.findByRole('heading', { name: /Highest checkout 121/ });
    expect(summary).toBeInTheDocument();
  });
});
