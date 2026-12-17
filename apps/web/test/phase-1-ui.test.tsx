/** Phase 1 – checkout trainer MVP: what a player can do in the app. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryRepositories, type Repositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function startSpecificDrill(user: ReturnType<typeof userEvent.setup>, score: number, style: 'quiz' | 'board') {
  await go('train');
  await user.click(await screen.findByRole('radio', { name: 'A specific finish' }));
  const input = screen.getByLabelText('Specific finish');
  await user.clear(input);
  await user.type(input, String(score));
  await user.click(screen.getByRole('radio', { name: style === 'quiz' ? 'Quiz: name the route' : 'At the board: enter your darts' }));
  await user.click(screen.getByRole('button', { name: 'Start' }));
}

async function throwDart(user: ReturnType<typeof userEvent.setup>, label: string) {
  const ring = label[0];
  if (ring === 'T') await user.click(screen.getByRole('button', { name: 'Treble' }));
  if (ring === 'D') await user.click(screen.getByRole('button', { name: 'Double' }));
  await user.click(await screen.findByRole('button', { name: label }));
}

function setup(repos: Repositories = createMemoryRepositories()) {
  const user = userEvent.setup();
  render(<App repos={repos} />);
  return { user, repos };
}

describe('Phase 1 – trainer app', () => {
  it('shows the checkout trainer on the home screen (and planned modes as coming soon)', async () => {
    setup();
    expect(await screen.findByRole('button', { name: /Checkout trainer/ })).toBeEnabled();
    // Every mode is available since phase 5; planned ones would be disabled cards.
    for (const card of screen.queryAllByRole('button', { name: /Coming in phase/ })) expect(card).toBeDisabled();
  });

  it('quiz: name a route for a chosen finish, get feedback and the reasoning', async () => {
    const { user } = setup();
    await startSpecificDrill(user, 81, 'quiz');
    expect(await screen.findByLabelText('Finish')).toHaveTextContent('81');
    await throwDart(user, 'T19');
    await throwDart(user, 'D12');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText(/recommended route/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Why?' }));
    const panel = await screen.findByRole('region', { name: 'Route explanation' });
    expect(within(panel).getByText(/Why T19 D12 over/)).toBeInTheDocument();
  });

  it('quiz: a worse route is ranked and explained', async () => {
    const { user } = setup();
    await startSpecificDrill(user, 81, 'quiz');
    await throwDart(user, 'T15');
    await throwDart(user, 'D18');
    await user.click(await screen.findByRole('button', { name: 'Check' }));
    expect(await screen.findByText(/That works: #\d+ of \d+ routes, \d+% as good/)).toBeInTheDocument();
    expect(screen.getByText(/D12 survives 2 misses/)).toBeInTheDocument();
  });

  it('at the board: re-plans after each dart', async () => {
    const { user } = setup();
    await startSpecificDrill(user, 81, 'board');
    expect(await screen.findByLabelText('T19 D12')).toBeInTheDocument();
    await throwDart(user, 'S19');
    expect(await screen.findByLabelText('Remaining')).toHaveTextContent('62');
    expect(screen.getByLabelText('T10 D16')).toBeInTheDocument();
    await throwDart(user, 'T10');
    await throwDart(user, 'D16');
    expect(await screen.findByText(/Checked out in 3 darts/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await throwDart(user, 'S1');
    await throwDart(user, 'Miss');
    await throwDart(user, 'Miss');
    expect(await screen.findByText('80 left')).toBeInTheDocument();
    expect(screen.getByText('Next visit')).toBeInTheDocument();
    expect(screen.getByText('Next visit').nextElementSibling).toHaveClass('chips'); // a route is shown
  });

  it('random finishes stay inside the chosen range', async () => {
    const { user } = setup();
    await go('train');
    await user.click(await screen.findByRole('button', { name: '131–170' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    const score = Number((await screen.findByLabelText('Finish')).textContent);
    expect(score).toBeGreaterThanOrEqual(131);
    expect(score).toBeLessThanOrEqual(170);
  });

  it('keeps finished and running sessions in the history', async () => {
    const { user } = setup();
    await startSpecificDrill(user, 40, 'quiz');
    await throwDart(user, 'D20');
    await user.click(await screen.findByRole('button', { name: 'Check' }));
    await go('history');
    expect(await screen.findByText(/Quiz · Finish 40/)).toBeInTheDocument();
    expect(screen.getByText('1/1')).toBeInTheDocument();
  });

  it('looks up any finish with the reasoning', async () => {
    const { user } = setup();
    await go('explore/62');
    await user.click(await screen.findByRole('radio', { name: '2' }));
    const panel = await screen.findByRole('region', { name: 'Route explanation' });
    expect(within(panel).getAllByLabelText('T10 D16').length).toBeGreaterThan(0);
  });

  it('trains 6-dart finishes at the board and plays a number of rounds you type in', async () => {
    const { user } = setup();
    await go('train');
    await user.click(await screen.findByRole('radio', { name: 'At the board: enter your darts' }));
    await user.click(screen.getByRole('radio', { name: '6' }));
    await user.click(screen.getByRole('radio', { name: 'A specific finish' }));
    const input = screen.getByLabelText('Specific finish');
    await user.clear(input);
    await user.type(input, '200');
    const rounds = screen.getByLabelText('Number of rounds');
    await user.clear(rounds);
    await user.type(rounds, '7');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByLabelText('Visit')).toHaveTextContent('Visit 1 of 2');
    expect(screen.getByText(/Round 1 \/ 7/)).toBeInTheDocument();
    for (const d of ['T20', 'T20', 'T20']) await throwDart(user, d);
    expect(screen.getByLabelText('Visit')).toHaveTextContent('Visit 2 of 2');
    await throwDart(user, 'D10');
    expect(await screen.findByRole('heading', { name: 'Checked out in 4 darts (2 visits)' })).toBeInTheDocument();
  });

  it('steps numbers with − / + (clamped to the allowed range), and typing still works', async () => {
    const { user } = setup();
    await go('train');
    await user.click(await screen.findByRole('radio', { name: 'A specific finish' }));
    const finish = screen.getByLabelText('Specific finish');
    await user.clear(finish);
    await user.type(finish, '169');
    await user.click(screen.getByRole('button', { name: 'Specific finish: one more' }));
    expect(finish).toHaveValue(170);
    expect(screen.getByRole('button', { name: 'Specific finish: one more' })).toBeDisabled();
    // Open-ended rounds: + starts from 10.
    await user.click(screen.getByRole('radio', { name: '∞' }));
    const rounds = screen.getByLabelText('Number of rounds');
    expect(rounds).toHaveValue(null);
    await user.click(screen.getByRole('button', { name: 'Number of rounds: one more' }));
    expect(rounds).toHaveValue(10);
    await user.click(screen.getByRole('button', { name: 'Number of rounds: one less' }));
    expect(rounds).toHaveValue(9);
  });

  it('quiz: shows what is left while you pick, partial credit for a close route, and the decision tree', async () => {
    const { user } = setup();
    await startSpecificDrill(user, 82, 'quiz');
    await throwDart(user, 'T20');
    expect(screen.getByLabelText('Remaining')).toHaveTextContent('22 left · 2 darts in hand');
    await throwDart(user, 'D11');
    expect(screen.getByLabelText('Remaining')).toHaveTextContent('Checked out');
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText(/That works: #\d+ of \d+ routes, \d+% as good/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'If I miss?' }));
    const tree = await screen.findByRole('region', { name: 'Decision tree' });
    // Opens on the route you named.
    expect(within(tree).getByRole('radio', { name: 'T20 D11' })).toHaveAttribute('aria-checked', 'true');
  });
});

