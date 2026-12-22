/** Phase 31 – safe saving in the app: settings changes don't undo each other, failed saves and errors are visible. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_X01_CONFIG, scoring } from '@dft/modes';
import { DEFAULT_SETTINGS, createMemoryRepositories, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';
import { refreshAll } from '../src/app/autoCalibrate';
import { createSaveTracker, type SaveFailure } from '../src/app/saveStatus';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
const x01 = (id = 'g', over: object = {}) => ({ id, modeId: 'x01', config: DEFAULT_X01_CONFIG, events: [], createdAt: Date.now(), updatedAt: Date.now(), finished: false, summary: null, ...over }) as SessionRecord;

async function setup(sessions: SessionRecord[] = [x01()]) {
  const repos = createMemoryRepositories();
  for (const s of sessions) await repos.sessions.save(s);
  const user = userEvent.setup();
  render(<App repos={repos} />);
  return { repos, user };
}
const stored = async (repos: Repositories) => (await repos.sessions.get('g'))!.events.length;
const pad = (n: string) => screen.getAllByRole('button').find((b) => b.textContent?.trim() === n)!;

afterEach(() => { vi.restoreAllMocks(); });

describe('Phase 31 – settings', () => {
  it('keeps Board when you then switch to visit totals and back', async () => {
    const { repos, user } = await setup();
    await go('game/g');
    await user.click(await screen.findByRole('radio', { name: 'Board' }));
    await user.click(screen.getByRole('radio', { name: 'Visit total' }));
    await user.click(screen.getByRole('radio', { name: 'Single darts' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Board' })).toBeChecked());
    expect(await repos.settings.load()).toMatchObject({ dartInput: 'board', x01Entry: 'darts' });
  });

  it('does not lose strategy changes you have not saved when another setting changes', async () => {
    const { repos, user } = await setup([]);
    await go('strategy');
    await user.click(await screen.findByRole('button', { name: 'D16' }));
    await user.click(screen.getByRole('checkbox', { name: 'Use my measured doubles' }));
    await waitFor(async () => expect((await repos.settings.load()).useMyDoubles).toBe(false));
    await act(async () => { await repos.settings.update({ doubleRatios: { 8: 1.3 } }); }); // a refit in the background
    expect(screen.getByRole('button', { name: 'D16' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await repos.settings.load()).favouriteDoubles).toEqual([16]));
    expect(await repos.settings.load()).toMatchObject({ useMyDoubles: false, doubleRatios: { 8: 1.3 } });
  });

  it('measures your doubles again when the stored ones were lost', async () => {
    const repos = createMemoryRepositories();
    const events = Array.from({ length: 120 }, (_, i) => ({ type: 'dart', hit: i % 2 ? 'D16' : 'S16', aim: 'D16' }));
    await repos.sessions.save(x01('d', { modeId: scoring.id, config: { aim: 'D16', rounds: null }, events }));
    await refreshAll(repos);
    const ratios = (await repos.settings.load()).doubleRatios;
    expect(ratios).toBeTruthy();
    await repos.settings.save(DEFAULT_SETTINGS);
    expect(await refreshAll(repos)).toBe('refitted');
    expect((await repos.settings.load()).doubleRatios).toEqual(ratios);
  });
});

describe('Phase 31 – failed saves', () => {
  it('says so when darts could not be saved, and saves them all with "Try again"', async () => {
    const { repos, user } = await setup();
    await go('game/g');
    await screen.findByRole('radio', { name: 'Board' });
    const save = vi.spyOn(repos.sessions, 'save').mockRejectedValue(new Error('QuotaExceededError'));
    await user.click(pad('20'));
    const alert = await screen.findByRole('alert', { name: 'Not saved' });
    expect(alert).toHaveTextContent(/QuotaExceededError/);
    await user.click(pad('19'));
    expect(await stored(repos)).toBe(0);
    await user.click(within(alert).getByRole('button', { name: 'Try again' })); // still failing: stays
    expect(await screen.findByRole('alert', { name: 'Not saved' })).toBeInTheDocument();
    save.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Not saved' })).not.toBeInTheDocument());
    expect(await stored(repos)).toBe(2);
  });

  it('goes away by itself when the next dart is saved', async () => {
    const { repos, user } = await setup();
    await go('game/g');
    await screen.findByRole('radio', { name: 'Board' });
    vi.spyOn(repos.sessions, 'save').mockRejectedValueOnce(new Error('busy'));
    await user.click(pad('20'));
    await screen.findByRole('alert', { name: 'Not saved' });
    await user.click(pad('20'));
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Not saved' })).not.toBeInTheDocument());
    expect(await stored(repos)).toBe(2);
  });

  it('says so when a setting could not be saved', async () => {
    const { repos, user } = await setup([]);
    await go('strategy');
    vi.spyOn(repos.settings, 'update').mockRejectedValue(new Error('no space'));
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert', { name: 'Not saved' })).toHaveTextContent(/settings.*no space/i);
    expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
  });
});

describe('Phase 31 – keeping track of failed saves', () => {
  it('unsaved darts keep their note when a setting fails too, and an older save that fails late does not count', async () => {
    const repos = createMemoryRepositories();
    let shown: SaveFailure | null = null;
    const tracker = createSaveTracker((f) => { shown = f; });
    const { sessions, settings } = tracker.guard(repos);
    const dart = { type: 'dart', hit: 'T20' };
    const save = vi.spyOn(repos.sessions, 'save');
    save.mockRejectedValueOnce(new Error('full'));
    await expect(sessions.save(x01())).rejects.toThrow('full');
    expect(shown).toMatchObject({ what: 'start' });
    save.mockRejectedValueOnce(new Error('full'));
    await expect(sessions.save(x01('g', { events: [dart] }))).rejects.toThrow('full');
    vi.spyOn(repos.settings, 'update').mockRejectedValueOnce(new Error('full'));
    await expect(settings.update({ throwSigma: 5 })).rejects.toThrow('full');
    expect(shown).toMatchObject({ what: 'darts' });
    await tracker.retry();
    expect(shown).toBeNull();

    let failLate!: (e: Error) => void;
    save.mockImplementationOnce(() => new Promise((_, no) => { failLate = no; }));
    const older = sessions.save(x01('g', { events: [dart, dart] }));
    await sessions.save(x01('g', { events: [dart, dart, dart] }));
    failLate(new Error('late'));
    await expect(older).rejects.toThrow('late');
    expect(shown).toBeNull();
    expect(await stored(repos)).toBe(3);
  });
});

describe('Phase 31 – a damaged session', () => {
  const bad = x01('bad', { config: {}, events: [{ type: 'dart', hit: 'T20' }] });

  it('leaves the menu usable when a page breaks, and can be deleted in History', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { repos, user } = await setup([bad]);
    await go('game/bad');
    const alert = await screen.findByRole('alert', { name: 'Page error' });
    expect(screen.getByRole('link', { name: 'Stats' })).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Open History' }));
    expect(await screen.findByText('Damaged session')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete session' }));
    await waitFor(async () => expect(await repos.sessions.list()).toHaveLength(0));
    await go('');
    expect(await screen.findByRole('heading', { name: 'Finish more legs.' })).toBeInTheDocument();
  });

  it('is left out of an import, with a note', async () => {
    const { repos, user } = await setup([]);
    await go('history');
    const file = new File([JSON.stringify({ format: 'dft-export', version: 1, exportedAt: 1, sessions: [bad, x01('fine')] })], 'x.json', { type: 'application/json' });
    await user.upload(await screen.findByLabelText('Import'), file);
    expect(await screen.findByText(/1 added.*1 damaged session left out/)).toBeInTheDocument();
    expect((await repos.sessions.list()).map((s) => s.id)).toEqual(['fine']);
  });
});
