/** Phase 10 – automatic backup in the app. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRepositories, newSessionId, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';
import { BACKUP_PREFS_KEY } from '../src/app/backup';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function seed(repos: Repositories, n: number) {
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    await repos.sessions.save({ id: newSessionId(), modeId: '121', config: {}, events: [], createdAt: now, updatedAt: now, finished: true, summary: { rounds: 1, successes: 1, successRate: 1 } } as SessionRecord);
  }
}

describe('Phase 10 – backup in the app', () => {
  beforeEach(() => {
    localStorage.clear();
    URL.createObjectURL = vi.fn(() => 'blob:backup');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => { vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'share'); Reflect.deleteProperty(navigator, 'canShare'); });

  it('reminds on the Play page once there is something to save; "Later" hides it for a day', async () => {
    const repos = createMemoryRepositories();
    await seed(repos, 3);
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('play');
    const banner = await screen.findByRole('region', { name: 'Backup reminder' });
    expect(banner).toHaveTextContent(/3 sessions/);
    await user.click(within(banner).getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('region', { name: 'Backup reminder' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(BACKUP_PREFS_KEY)!).snoozeUntil).toBeGreaterThan(Date.now());
  });

  it('backs up with the share sheet (Save to Files) where the phone offers it, and remembers when', async () => {
    const repos = createMemoryRepositories();
    await seed(repos, 3);
    const shared: File[][] = [];
    Object.assign(navigator, {
      canShare: () => true,
      share: vi.fn(async (d: { files: File[] }) => { shared.push(d.files); }),
    });
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('history');
    const section = await screen.findByRole('region', { name: 'Backup' });
    expect(section).toHaveTextContent('Last backup: never');
    await user.click(within(section).getByRole('button', { name: 'Back up now' }));
    expect(await within(section).findByText(/Last backup: today/)).toBeInTheDocument();
    expect(shared[0]![0]!.name).toMatch(/^dft-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const content = JSON.parse(await shared[0]![0]!.text());
    expect(content.sessions).toHaveLength(3);
    await go('play');
    expect(screen.queryByRole('region', { name: 'Backup reminder' })).not.toBeInTheDocument();
  });

  it('downloads the file where sharing files is not possible; a cancelled share is not a backup', async () => {
    const repos = createMemoryRepositories();
    await seed(repos, 1);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('history');
    const section = await screen.findByRole('region', { name: 'Backup' });
    // Share sheet closed without saving.
    Object.assign(navigator, { canShare: () => true, share: vi.fn(async () => { throw new DOMException('cancelled', 'AbortError'); }) });
    await user.click(within(section).getByRole('button', { name: 'Back up now' }));
    expect(within(section).getByText('Last backup: never')).toBeInTheDocument();
    // No file sharing: download instead.
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
    await user.click(within(section).getByRole('button', { name: 'Back up now' }));
    expect(click).toHaveBeenCalled();
    expect(await within(section).findByText(/Last backup: today/)).toBeInTheDocument();
  });

  it('lets you choose how often to be reminded', async () => {
    const user = userEvent.setup();
    render(<App repos={createMemoryRepositories()} />);
    await go('history');
    const section = await screen.findByRole('region', { name: 'Backup' });
    await user.selectOptions(within(section).getByRole('combobox', { name: 'Remind me' }), 'Never');
    expect(JSON.parse(localStorage.getItem(BACKUP_PREFS_KEY)!).everyDays).toBe(0);
  });
});
