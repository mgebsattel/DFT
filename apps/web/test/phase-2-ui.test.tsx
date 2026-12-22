/** Phase 2 – personalisation in the app: stats, weakest-first drills, strategy editor. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, type CheckoutDrillConfig, type DrillEvent } from '@dft/modes';
import { createMemoryRepositories, type Repositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function seed(repos: Repositories, score: number, answers: string[]) {
  const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'quiz', rounds: answers.length, source: { kind: 'fixed', score } };
  const events: DrillEvent[] = answers.map((a) => ({ type: 'answer', route: a.split(' ') }));
  await repos.sessions.save({ id: `seed-${score}`, modeId: 'checkout-drill', config, events, createdAt: score, updatedAt: score, finished: true, summary: null });
}

function setup() {
  const repos = createMemoryRepositories();
  const user = userEvent.setup();
  render(<App repos={repos} />);
  return { user, repos };
}

describe('Phase 2 – personalisation in the app', () => {
  it('shows success per finish and the weakest finishes', async () => {
    const { user, repos } = setup();
    await seed(repos, 61, ['S20 D20', 'S20 D20', 'T15 D8']); // S20 D20 doesn't check out 61
    await seed(repos, 62, ['T10 D16', 'T10 D16']);
    await go('stats');
    await user.click(await screen.findByRole('radio', { name: /Quiz/ }));
    const weakest = await screen.findByRole('region', { name: 'Weakest finishes' });
    const rows = within(weakest).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('61');
    expect(rows[0]).toHaveTextContent('1/3');
    expect(screen.getByRole('region', { name: 'All finishes' })).toBeInTheDocument();
  });

  it('colours the finishes by darts thrown at the board, not by quiz answers', async () => {
    const { user, repos } = setup();
    await seed(repos, 61, ['T15 D8', 'T15 D8']); // quiz only: right both times
    await go('stats');
    const grid = await screen.findByRole('region', { name: 'All finishes' });
    expect(within(grid).getByText('61')).toHaveClass('unplayed');
    expect(screen.getByText(/No finishes thrown at the board yet/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Weakest finishes' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Quiz/ }));
    expect(within(screen.getByRole('region', { name: 'All finishes' })).getByText('61')).not.toHaveClass('unplayed');
  });

  it('starts a weakest-first drill from the stats screen', async () => {
    const { user, repos } = setup();
    await seed(repos, 61, ['S20 D20', 'S20 D20']);
    await go('stats');
    await user.click(await screen.findByRole('radio', { name: /Quiz/ }));
    await user.click(await screen.findByRole('button', { name: /Train weakest finishes/ }));
    expect(await screen.findByText(/Weakest first/)).toBeInTheDocument();
    expect(await screen.findByLabelText('Finish')).toHaveTextContent('61'); // only the weakest finishes
  });

  it('keeps "Weakest first" when the range changes', async () => {
    const { user } = setup();
    await go('train');
    await user.click(await screen.findByRole('radio', { name: 'Weakest first' }));
    await user.click(screen.getByRole('button', { name: '61–100' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText(/Weakest first · 61–100/)).toBeInTheDocument();
    const score = Number((await screen.findByLabelText('Finish')).textContent);
    expect(score).toBeGreaterThanOrEqual(61);
    expect(score).toBeLessThanOrEqual(100);
  });

  it('shows where the player deviates from the recommendation', async () => {
    const { repos } = setup();
    await seed(repos, 81, ['T15 D18']);
    await seed(repos, 78, ['T14 D18']);
    await go('stats');
    const dev = await screen.findByRole('region', { name: 'Your habits' });
    expect(within(dev).getByText(/D18/)).toBeInTheDocument();
  });

  it('edits the strategy profile, and recommendations follow it', async () => {
    const { user, repos } = setup();
    await go('strategy');
    await user.click(await screen.findByRole('button', { name: 'D20' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await repos.settings.load()).favouriteDoubles).toEqual([20]);
    await go('explore/56');
    const panel = await screen.findByRole('region', { name: 'Route explanation' });
    expect(within(panel).getAllByLabelText(/D20$/).length).toBeGreaterThan(0);
  });

  it('changes criterion weights and can reset them', async () => {
    const { user, repos } = setup();
    await go('strategy');
    const slider = await screen.findByRole('slider', { name: 'Finishing double' });
    await act(async () => {
      // range inputs can't be typed into; set the value like a drag would
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(slider, '6');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await repos.settings.load()).strategyWeights).toMatchObject({ 'double-quality': 6 });
    await user.click(screen.getByRole('button', { name: 'Reset to standard' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await repos.settings.load()).strategyWeights).toBeNull();
  });
});
