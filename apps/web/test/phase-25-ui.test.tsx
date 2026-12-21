/** Phase 25 – CSV export in the app (History, next to Export / Import). */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRepositories } from '@dft/storage';
import { App } from '../src/app/App';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

describe('Phase 25 – CSV export', () => {
  const blobs: Blob[] = [];
  beforeEach(() => {
    blobs.length = 0;
    URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:csv'; });
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it('downloads your darts and your sessions as CSV files', async () => {
    const repos = createMemoryRepositories();
    const user = userEvent.setup();
    render(<App repos={repos} />);
    const events = ['T20', 'S20', 'S1'].map((hit) => ({ type: 'dart', hit, aim: 'T20' }));
    await repos.sessions.save({ id: 's1', modeId: 'scoring', config: { aim: 'T20', rounds: null }, events, createdAt: Date.now(), updatedAt: Date.now(), finished: true, summary: null });
    await go('history');
    await user.click(await screen.findByRole('button', { name: 'Darts (CSV)' }));
    const darts = await blobs[0]!.text();
    expect(darts.replace(/^﻿/, '').split('\r\n')[0]).toMatch(/^session,date,time,mode,dart,/);
    expect(darts.trimEnd().split('\r\n')).toHaveLength(4);
    expect(screen.getByRole('status')).toHaveTextContent(/3 darts/);
    await user.click(screen.getByRole('button', { name: 'Sessions (CSV)' }));
    const sessions = await blobs[1]!.text();
    expect(sessions).toMatch(/s1,.*,Scoring trainer,/);
    expect(screen.getByRole('status')).toHaveTextContent(/1 session/);
  });
});
