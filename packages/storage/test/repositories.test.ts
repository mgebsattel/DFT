import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createDexieRepositories, createMemoryRepositories, DEFAULT_SETTINGS, newSessionId, type Repositories, type SessionRecord } from '../src';

const rec = (id: string, createdAt: number, modeId = 'checkout-drill'): SessionRecord => ({
  id, modeId, config: { a: 1 }, events: [{ type: 'skip' }], createdAt, updatedAt: createdAt, finished: false, summary: null,
});

let n = 0;
describe.each<[string, () => Repositories]>([
  ['memory', createMemoryRepositories],
  ['indexeddb (dexie)', () => createDexieRepositories(`dft-test-${n++}`)],
])('%s repositories', (_, make) => {
  it('saves, reads, updates and removes sessions', async () => {
    const { sessions } = make();
    await sessions.save(rec('a', 1));
    expect(await sessions.get('a')).toEqual(rec('a', 1));
    await sessions.save({ ...rec('a', 1), finished: true });
    expect((await sessions.get('a'))?.finished).toBe(true);
    await sessions.remove('a');
    expect(await sessions.get('a')).toBeUndefined();
  });

  it('lists newest first, filtered and limited', async () => {
    const { sessions } = make();
    await sessions.save(rec('old', 1));
    await sessions.save(rec('new', 3));
    await sessions.save(rec('x01', 2, 'x01'));
    expect((await sessions.list()).map((r) => r.id)).toEqual(['new', 'x01', 'old']);
    expect((await sessions.list({ modeId: 'checkout-drill' })).map((r) => r.id)).toEqual(['new', 'old']);
    expect(await sessions.list({ limit: 1 })).toHaveLength(1);
  });

  it('does not leak mutations of stored objects', async () => {
    const { sessions } = make();
    const r = rec('m', 1);
    await sessions.save(r);
    (r.config as { a: number }).a = 2;
    expect((await sessions.get('m'))?.config).toEqual({ a: 1 });
  });

  it('loads default settings and saves changes', async () => {
    const { settings } = make();
    expect(await settings.load()).toEqual(DEFAULT_SETTINGS);
    await settings.save({ ...DEFAULT_SETTINGS, favouriteDoubles: [16] });
    expect((await settings.load()).favouriteDoubles).toEqual([16]);
  });
});

it('creates unique session ids', () => {
  expect(newSessionId()).not.toBe(newSessionId());
});
