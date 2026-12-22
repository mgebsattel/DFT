/**
 * Phase 33 – tablets in landscape. The two columns are CSS (checked in a real browser); here: every play screen keeps
 * what you read and what you tap apart, in the same order as on the phone, and phones never get the wide layout.
 */
import { readFileSync } from 'node:fs';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, aroundTheClock, bobs27, cricket, oneTwentyOne, scoring, setupDrill } from '@dft/modes';
import { createMemoryRepositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
async function open(route: string, modeId: string, config: unknown, events: unknown[] = []) {
  const repos = createMemoryRepositories();
  await repos.sessions.save({ id: 'g', modeId, config, events, createdAt: 1, updatedAt: 1, finished: false, summary: null } as SessionRecord);
  render(<App repos={repos} />);
  await go(`${route}/g`);
  await waitFor(() => expect(document.querySelector('.play-area')).not.toBeNull());
  return { info: document.querySelector<HTMLElement>('.play-info')!, input: document.querySelector<HTMLElement>('.play-input')! };
}
const board = { ...DEFAULT_DRILL_CONFIG, source: { kind: 'fixed', score: 121 } };

describe('Phase 33 – play screens: read on one side, tap on the other', () => {
  it.each<[string, string, string, unknown, string]>([
    ['X01', 'game', 'x01', { ...DEFAULT_X01_CONFIG, players: ['You', 'Sam'] }, 'Scores'],
    ['121', 'game', oneTwentyOne.id, oneTwentyOne.defaultConfig, 'Remaining'],
    ['scoring', 'game', scoring.id, scoring.defaultConfig, 'Average'],
    ['Around the Clock', 'game', aroundTheClock.id, aroundTheClock.defaultConfig, 'Target'],
    ["Bob's 27", 'game', bobs27.id, bobs27.defaultConfig, 'Target'],
    ['Cricket', 'game', cricket.id, cricket.defaultConfig, 'Cricket board'],
    ['checkout trainer at the board', 'session', 'checkout-drill', { ...board, style: 'board' }, 'Remaining'],
    ['checkout quiz', 'session', 'checkout-drill', { ...board, style: 'quiz' }, 'Finish'],
    ['simulated checkouts', 'session', 'checkout-drill', { ...board, style: 'sim' }, 'Remaining'],
    ['set-up trainer', 'setup', setupDrill.id, { ...DEFAULT_SETUP_CONFIG, style: 'board' }, 'Remaining'],
    ['set-up quiz', 'setup', setupDrill.id, { ...DEFAULT_SETUP_CONFIG, style: 'quiz' }, 'Start score'],
  ])('%s', async (_, route, modeId, config, read) => {
    const { info, input } = await open(route, modeId, config);
    expect(within(info).getByLabelText(read)).toBeInTheDocument();
    expect(within(input).getByRole('button', { name: 'Treble' })).toBeInTheDocument();
    expect(within(info).queryByRole('button', { name: 'Treble' })).toBeNull();
    expect(info.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('X01 swaps the input for the visit total and keeps the scores in place', async () => {
    const { info, input } = await open('game', 'x01', { ...DEFAULT_X01_CONFIG });
    const scores = within(info).getByLabelText('Scores');
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Visit total' }));
    await waitFor(() => expect(input.querySelector('.total-pad')).not.toBeNull());
    expect(within(info).getByLabelText('Scores')).toBe(scores);
  });
});

describe('Phase 33 – when the wide layout applies', () => {
  const css = readFileSync('apps/web/src/styles.css', 'utf8');

  it('needs landscape, 900 px of width and 600 px of height, so a phone on its side keeps the phone layout', () => {
    const wide = css.match(/@media[^{]*orientation: landscape[^{]*/g) ?? [];
    expect(wide.length).toBeGreaterThan(0);
    for (const q of wide) expect(q).toMatch(/\(min-width: 900px\) and \(min-height: 600px\) and \(orientation: landscape\)/);
  });

  it('the installed app may be turned', () => {
    expect(readFileSync('apps/web/vite.config.ts', 'utf8')).toMatch(/orientation: 'any'/);
  });
});
