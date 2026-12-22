/** Phase 32 – a true strategy preview and less work per page. */
import { Suspense } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customProfile, strategyPreview } from '@dft/core';
import { DEFAULT_X01_CONFIG } from '@dft/modes';
import { DEFAULT_SETTINGS, createMemoryRepositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';
import { BACKUP_PREFS_KEY } from '../src/app/backup';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 100)); });
const x01 = (id: string) => ({ id, modeId: 'x01', config: DEFAULT_X01_CONFIG, events: [], createdAt: Date.now(), updatedAt: Date.now(), finished: false, summary: null }) as SessionRecord;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Phase 32 – strategy preview', () => {
  it('shows the effect of your fitted scatter, not of a round one', async () => {
    const throwSpec = { sx: 12, sy: 22, bx: 2, by: -6 };
    const throwSigma = 16.2;
    const repos = createMemoryRepositories();
    await repos.settings.save({ ...DEFAULT_SETTINGS, engine: 'skill', skillSource: 'calibrated', throwSigma, throwSpec });
    render(<App repos={repos} />);
    await go('strategy');
    const profile = customProfile({ name: 'You' });
    const mine = strategyPreview({ profile, skill: { throwSigma, throwSpec } });
    expect(strategyPreview({ profile, skill: { throwSigma } }).changed).not.toBe(mine.changed);
    const box = await screen.findByRole('region', { name: 'Preview' });
    await waitFor(() => expect(box).toHaveTextContent(`Changes the route for ${mine.changed} finishes`), { timeout: 10_000 });
    // Picking a level previews that level's round scatter.
    await userEvent.setup().click(screen.getByRole('radio', { name: /^Club/ }));
    const club = strategyPreview({ profile, skill: { throwSigma: 17 } });
    await waitFor(() => expect(box).toHaveTextContent(`Changes the route for ${club.changed} finishes`), { timeout: 10_000 });
  }, 30_000);
});

describe('Phase 32 – less work per page', () => {
  it('loads the sessions once for all pages, and again when the app comes back to the front', async () => {
    const repos = createMemoryRepositories();
    await repos.sessions.save(x01('a'));
    const list = vi.spyOn(repos.sessions, 'list');
    render(<App repos={repos} />);
    await settle();
    for (const p of ['play', 'stats', 'history', 'trends', '']) { await go(p); await settle(); }
    expect(list).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await go('history');
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('prepares the backup file only when a backup is due, or on the History page', async () => {
    localStorage.setItem(BACKUP_PREFS_KEY, JSON.stringify({ lastAt: Date.now(), everyDays: 7, snoozeUntil: null }));
    const RealFile = File;
    const made = vi.fn();
    vi.stubGlobal('File', class extends RealFile { constructor(...a: ConstructorParameters<typeof File>) { super(...a); made(); } });
    const repos = createMemoryRepositories();
    for (const id of ['a', 'b', 'c']) await repos.sessions.save(x01(id));
    render(<App repos={repos} />);
    await settle();
    await go('play');
    await settle();
    expect(made).not.toHaveBeenCalled();
    await go('history');
    await waitFor(() => expect(made).toHaveBeenCalled());
  });

  it('a backup right after an import has the imported sessions', async () => {
    const shared: File[] = [];
    Object.assign(navigator, { canShare: () => true, share: async (d: { files: File[] }) => { shared.push(d.files[0]!); } });
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('history');
    const file = new File([JSON.stringify({ format: 'dft-export', version: 1, exportedAt: 1, sessions: [x01('new')] })], 'x.json', { type: 'application/json' });
    await user.upload(await screen.findByLabelText('Import'), file);
    await screen.findByText(/1 added/);
    await user.click(within(screen.getByRole('region', { name: 'Backup' })).getByRole('button', { name: 'Back up now' }));
    await waitFor(() => expect(shared).toHaveLength(1));
    expect(JSON.parse(await shared[0]!.text()).sessions).toHaveLength(1);
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
  });
});

describe('Phase 32 – a page file that cannot be loaded', () => {
  it('asks to reload instead of blaming a damaged session', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { lazyPage } = await import('../src/app/lazyPage');
    const { ErrorBoundary } = await import('../src/app/ErrorBoundary');
    const Page = lazyPage(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    render(<ErrorBoundary><Suspense fallback={null}><Page /></Suspense></ErrorBoundary>);
    const note = await screen.findByRole('alert', { name: 'Page error' });
    expect(note).toHaveTextContent(/could not be loaded/);
    expect(note).not.toHaveTextContent(/damaged/);
    expect(within(note).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(within(note).queryByRole('button', { name: 'Open History' })).not.toBeInTheDocument();
  });
});

describe('Phase 32 – analyses in workers', () => {
  class FakeWorker {
    static all: FakeWorker[] = [];
    sent: { id: number; task: string; args: unknown }[] = [];
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor() { FakeWorker.all.push(this); }
    postMessage(m: { id: number; task: string; args: unknown }) { this.sent.push(structuredClone(m)); }
    terminate() {}
  }

  it('finish map and preview have their own worker, so they never wait for Insights; errors come back', async () => {
    FakeWorker.all = [];
    vi.stubGlobal('Worker', FakeWorker);
    vi.resetModules();
    const { runAnalysis } = await import('../src/app/analysis');
    const insights = runAnalysis('insights', { sessions: [], options: { sigma: 17 } });
    const map = runAnalysis('finishMap', { sessions: [], sigma: 17, spec: null });
    const preview = runAnalysis('strategyPreview', { profile: customProfile({}) });
    expect(FakeWorker.all.map((w) => w.sent.map((m) => m.task))).toEqual([['insights'], ['finishMap', 'strategyPreview']]);
    const [slow, quick] = FakeWorker.all as [FakeWorker, FakeWorker];
    quick.onmessage!({ data: { id: quick.sent[1]!.id, error: 'broken' } });
    await expect(preview).rejects.toThrow('broken');
    quick.onmessage!({ data: { id: quick.sent[0]!.id, result: [] } });
    expect(await map).toEqual([]);
    // The worker itself fails (e.g. its file is gone after an update): nobody waits forever, and the next run starts a new one.
    slow.onerror!({ message: 'no file' });
    await expect(insights).rejects.toThrow('no file');
    void runAnalysis('insights', { sessions: [], options: { sigma: 17 } });
    expect(FakeWorker.all).toHaveLength(3);
  });
});
