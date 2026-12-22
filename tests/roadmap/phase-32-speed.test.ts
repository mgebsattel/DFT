/** Phase 32 – a true strategy preview, and sessions loaded once: the logic. */
import 'fake-indexeddb/auto'; // before Dexie
import { describe, expect, it, vi } from 'vitest';
import { bestRoute, chartAgreement, customProfile, ellipticalModel, formatRoute, gaussianModel, label, strategyPreview, throwModelFor } from '@dft/core';
import { cacheSessions, createDexieRepositories, createMemoryRepositories, type Repositories, type SessionRecord } from '@dft/storage';

describe('Phase 32 – strategy preview', () => {
  const spec = { sx: 12, sy: 22, bx: 2, by: -6 };
  const sigma = Math.sqrt(spec.sx * spec.sy);

  it('uses the shape and aim bias of your scatter, as the advice in games does', () => {
    const profile = customProfile({ name: 'You' });
    const p = strategyPreview({ profile, skill: { throwSigma: sigma, throwSpec: spec } });
    const routes = (m: ReturnType<typeof gaussianModel>) => Array.from({ length: 169 }, (_, i) => bestRoute(i + 2, 3, { profile, throwModel: m }));
    const mine = routes(ellipticalModel(spec));
    const changed = mine.filter((r, i) => r && formatRoute(r) !== formatRoute(bestRoute(i + 2, 3)!)).length;
    expect(p.changed).toBe(changed);
    for (const d of p.diffs) expect(d.mine).toEqual(mine[d.score - 2]!.map(label));
    // Round scatter of the same size gives other routes: that is what the page showed before.
    expect(routes(gaussianModel(sigma)).some((r, i) => r && formatRoute(r) !== formatRoute(mine[i]!))).toBe(true);
  }, 30_000);

  it('includes your measured doubles, and ignores the scatter for the Standard engine', () => {
    const ratios = { 16: 1.5, 20: 0.6 };
    const profile = customProfile({ name: 'You', doubleRatios: ratios });
    const p = strategyPreview({ profile, skill: { throwSigma: 17, doubleRatios: ratios } });
    expect(p.agreement).toBe(chartAgreement({ profile, throwModel: throwModelFor({ throwSigma: 17, doubleRatios: ratios })! }).rate);
    const std = strategyPreview({ profile: customProfile({}) });
    expect(std).toEqual({ agreement: chartAgreement().rate, standard: chartAgreement().rate, changed: 0, diffs: [] });
    expect(structuredClone(p)).toEqual(p); // it comes back from a worker
  }, 30_000);
});

const rec = (id: string, createdAt: number, over: object = {}) => ({ id, modeId: 'x01', config: { a: 1 }, events: [], createdAt, updatedAt: createdAt, finished: false, summary: null, ...over }) as SessionRecord;
const ids = (rows: readonly SessionRecord[]) => rows.map((r) => r.id);
let n = 0;

describe.each<[string, () => Repositories]>([
  ['memory', createMemoryRepositories],
  ['indexeddb', () => createDexieRepositories(`dft-32-${n++}`)],
])('Phase 32 – sessions loaded once (%s)', (_, make) => {
  it('reads the store once and stays right after saves and deletes', async () => {
    const inner = make();
    await inner.sessions.save(rec('b', 2));
    const list = vi.spyOn(inner.sessions, 'list');
    const { sessions } = cacheSessions(inner);
    const [first, second] = await Promise.all([sessions.list(), sessions.list({ modeId: 'x01' })]);
    expect([ids(first), ids(second)]).toEqual([['b'], ['b']]);
    await sessions.save(rec('a', 1, { modeId: '121' }));
    await sessions.save(rec('c', 3));
    await sessions.save(rec('b', 2, { finished: true }));
    expect(ids(await sessions.list())).toEqual(['c', 'b', 'a']);
    expect((await sessions.list())[1]!.finished).toBe(true);
    expect(ids(await sessions.list({ modeId: 'x01' }))).toEqual(['c', 'b']);
    expect(ids(await sessions.list({ limit: 2 }))).toEqual(['c', 'b']);
    await sessions.remove('c');
    expect(ids(await sessions.list())).toEqual(['b', 'a']);
    expect(list).toHaveBeenCalledTimes(1);
    expect(await sessions.list()).toEqual(await inner.sessions.list());
  });

  it('sees a session saved while the list is loading, and what removing a profile changes', async () => {
    const repos = cacheSessions(make());
    const sam = await repos.profiles.create('Sam');
    const [, rows] = await Promise.all([repos.sessions.save(rec('s', 1, { profileId: sam.id })), repos.sessions.list()]);
    expect(rows.length).toBeLessThanOrEqual(1);
    expect(ids(await repos.sessions.list())).toEqual(['s']);
    await repos.profiles.remove(sam.id);
    expect(await repos.sessions.list()).toEqual([]);
  });

  it('lists by mode straight from the store: newest first, limited', async () => {
    const { sessions } = make();
    for (const [id, t, modeId] of [['a', 1, 'x01'], ['b', 4, '121'], ['c', 3, 'x01'], ['d', 2, 'x01']] as const) await sessions.save(rec(id, t, { modeId }));
    expect(ids(await sessions.list({ modeId: 'x01' }))).toEqual(['c', 'd', 'a']);
    expect(ids(await sessions.list({ modeId: 'x01', limit: 2 }))).toEqual(['c', 'd']);
    expect(ids(await sessions.list({ limit: 2 }))).toEqual(['b', 'c']);
  });
});

describe('Phase 32 – the loaded sessions stay honest', () => {
  it('a failed save is not listed, a failed load is tried again, and refresh reads changes from another tab', async () => {
    const inner = createMemoryRepositories();
    const repos = cacheSessions(inner);
    vi.spyOn(inner.sessions, 'list').mockRejectedValueOnce(new Error('busy'));
    await expect(repos.sessions.list()).rejects.toThrow('busy');
    expect(await repos.sessions.list()).toEqual([]);
    vi.spyOn(inner.sessions, 'save').mockRejectedValueOnce(new Error('full'));
    await expect(repos.sessions.save(rec('x', 1))).rejects.toThrow('full');
    expect(await repos.sessions.list()).toEqual([]);
    await inner.sessions.save(rec('other-tab', 1));
    expect(await repos.sessions.list()).toEqual([]);
    repos.refresh();
    expect(ids(await repos.sessions.list())).toEqual(['other-tab']);
  });

  it('a caller sorting its list does not change the next one', async () => {
    const repos = cacheSessions(createMemoryRepositories());
    await repos.sessions.save(rec('a', 1));
    await repos.sessions.save(rec('b', 2));
    (await repos.sessions.list()).reverse();
    expect(ids(await repos.sessions.list())).toEqual(['b', 'a']);
  });
});
