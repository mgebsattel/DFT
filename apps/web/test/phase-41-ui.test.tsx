/** Phase 41 – the achievements block on Stats and its page. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_X01_CONFIG } from '@dft/modes';
import { createMemoryRepositories, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function open(path: string, repos: Repositories = createMemoryRepositories()) {
  render(<App repos={repos} />);
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  return userEvent.setup();
}
const d = (...hits: string[]) => hits.map((hit) => ({ type: 'dart', hit, aim: 'T20' }));
async function filled() {
  const repos = createMemoryRepositories();
  const save = (id: string, modeId: string, config: unknown, events: unknown[]) =>
    repos.sessions.save({ id, modeId, config, events, createdAt: 1, updatedAt: 1, finished: true, summary: null } as unknown as SessionRecord);
  await save('nine', 'x01', DEFAULT_X01_CONFIG, d('T20', 'T20', 'T20', 'T20', 'T20', 'T20', 'T20', 'T19', 'D12'));
  await save('dd', 'x01', { ...DEFAULT_X01_CONFIG, startScore: 110 }, d('S20', 'Bull', 'D20'));
  await save('totals', 'x01', DEFAULT_X01_CONFIG, [{ type: 'visit', total: 60 }]);
  await save('score', 'scoring', { aim: 'T20', rounds: 1 }, d('T20', 'T20', 'T20'));
  return repos;
}
const badge = (page: HTMLElement, name: string) => within(page).getByRole('listitem', { name });

describe('Phase 41 – achievements', () => {
  it('Stats has the block, also before you played, and it leads to the page', async () => {
    await open('stats');
    const block = await screen.findByRole('region', { name: 'Achievements' });
    expect(block).toHaveTextContent('0/56');
    expect(within(block).getByRole('link', { name: /See them all/ })).toHaveAttribute('href', '#/achievements');
  });
  it('the block counts all four', async () => {
    await open('stats', await filled());
    const block = await screen.findByRole('region', { name: 'Achievements' });
    for (const t of ['1/56', '3×', 'best 141', 'best 9', '1double/double']) expect(block).toHaveTextContent(t);
  });
  it('the page lists every one with its counter; practice can be left out', async () => {
    const user = await open('achievements', await filled());
    const combos = await screen.findByRole('region', { name: 'Combinations' });
    expect(within(combos).getAllByRole('listitem')).toHaveLength(56);
    expect(badge(combos, 'T20 T20 T20: 3×')).toBeInTheDocument();
    expect(badge(combos, 'T20 T20 T19: not yet')).toBeInTheDocument();
    expect(badge(screen.getByRole('region', { name: 'High finishes' }), '141: 1×')).toBeInTheDocument();
    expect(badge(screen.getByRole('region', { name: '9 to 18 darters' }), '9 darts: 1×')).toBeInTheDocument();
    expect(badge(screen.getByRole('region', { name: 'Double/double finishes' }), 'Bull D20: 1×')).toBeInTheDocument();
    expect(screen.getByText(/1 visit entered as a total/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Only X01' }));
    expect(badge(screen.getByRole('region', { name: 'Combinations' }), 'T20 T20 T20: 2×')).toBeInTheDocument();
  });
});
