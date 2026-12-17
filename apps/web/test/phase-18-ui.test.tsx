/** Phase 18 – the app refits your scatter and doubles only when your sessions or settings changed. */
import { describe, expect, it } from 'vitest';
import { scoring } from '@dft/modes';
import { DEFAULT_SETTINGS, createMemoryRepositories, newSessionId, type SessionRecord } from '@dft/storage';
import { refreshAll } from '../src/app/autoCalibrate';

describe('Phase 18 – refits only on change', () => {
  it('skips the refit when nothing changed, and runs it after a new session or a settings change', async () => {
    const repos = createMemoryRepositories();
    await repos.settings.save({ ...DEFAULT_SETTINGS, skillSource: 'calibrated' });
    const save = async () => {
      const now = Date.now();
      const events = Array.from({ length: 30 }, (_, i) => ({ type: 'dart', hit: i % 3 ? 'S20' : 'T20', aim: 'T20', at: { x: (i % 5) - 2, y: 100 + (i % 7) - 3 } }));
      await repos.sessions.save({ id: newSessionId(), modeId: scoring.id, config: { aim: 'T20', rounds: null }, events, createdAt: now, updatedAt: now, finished: true, summary: null } as SessionRecord);
    };
    await save();
    expect(await refreshAll(repos)).toBe('refitted');
    expect(await refreshAll(repos)).toBe('unchanged');
    await save();
    expect(await refreshAll(repos)).toBe('refitted');
    expect(await refreshAll(repos)).toBe('unchanged');
    await repos.settings.save({ ...(await repos.settings.load()), throwSigma: 25, skillSource: 'club' });
    expect(await refreshAll(repos)).toBe('refitted');
  });
});
