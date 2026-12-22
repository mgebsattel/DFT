/** Phase 31 – safe saving and a faster leg engine: settings change field by field, damaged sessions stay out. */
import 'fake-indexeddb/auto'; // before Dexie
import { describe, expect, it } from 'vitest';
import { ALL_TARGETS, ellipticalModel, gaussianModel, isDouble, isTreble, legSolver, scoreOf, type OutRule, type ThrowModel } from '@dft/core';
import { DEFAULT_DRILL_CONFIG, DEFAULT_X01_CONFIG, aroundTheClock, bobs27, isReadableSession, oneTwentyOne } from '@dft/modes';
import {
  DEFAULT_SETTINGS, createDexieRepositories, createMemoryRepositories, importBundle, scopeToProfile, type ExportBundle, type Repositories, type SessionRecord, type Settings,
} from '@dft/storage';

let n = 0;
describe.each<[string, () => Repositories]>([
  ['memory', createMemoryRepositories],
  ['indexeddb', () => createDexieRepositories(`dft-31-${n++}`)],
])('Phase 31 – settings change field by field (%s)', (_, make) => {
  it('two changes made at the same time both stay', async () => {
    const { settings } = make();
    await Promise.all([settings.update({ dartInput: 'board' }), settings.update({ x01Entry: 'total' }), settings.update({ throwSigma: 21 })]);
    expect(await settings.load()).toEqual({ ...DEFAULT_SETTINGS, dartInput: 'board', x01Entry: 'total', throwSigma: 21 });
  });

  it('tells listeners about every change, for each profile on its own', async () => {
    const repos = make();
    const sam = await repos.profiles.create('Sam');
    const mine: Settings[] = [], sams: Settings[] = [];
    const stop = repos.settings.subscribe((s) => mine.push(s));
    scopeToProfile(repos, sam.id).settings.subscribe((s) => sams.push(s));
    await repos.settings.update({ throwSigma: 9 });
    await repos.settings.save({ ...DEFAULT_SETTINGS, throwSigma: 10 });
    // Another view of the same profile's settings, as an import uses.
    await repos.profiles.settingsFor(sam.id).update({ throwSigma: 30 });
    stop();
    await repos.settings.update({ throwSigma: 11 });
    expect(mine.map((s) => s.throwSigma)).toEqual([9, 10]);
    expect(sams.map((s) => s.throwSigma)).toEqual([30]);
  });
});

const session = (over: Partial<Record<keyof SessionRecord, unknown>> = {}) => ({
  id: 'ok', modeId: 'x01', config: DEFAULT_X01_CONFIG, events: [{ type: 'dart', hit: 'T20' }], createdAt: 1, updatedAt: 1, finished: false, summary: null, ...over,
}) as SessionRecord;
const bundle = (sessions: unknown[]) => ({ format: 'dft-export', version: 1, exportedAt: 1, sessions }) as unknown as ExportBundle;

describe('Phase 31 – damaged sessions are not imported', () => {
  it('leaves out sessions with missing or wrong fields, keeps the rest, and counts them', async () => {
    const repos = createMemoryRepositories();
    const r = await importBundle(repos, bundle([
      session(), session({ id: 'a', config: undefined }), session({ id: 'b', events: [null] }), session({ id: 'c', createdAt: undefined }),
      session({ id: 'd', updatedAt: NaN }), session({ id: '' }), session({ id: 'e', summary: 'x' }), null,
    ]));
    expect(r).toEqual({ added: 1, updated: 0, kept: 0, skipped: 7 });
    expect((await repos.sessions.list()).map((s) => s.id)).toEqual(['ok']);
  });

  it('asks the caller whether a session can be read', async () => {
    const repos = createMemoryRepositories();
    const r = await importBundle(repos, bundle([session(), session({ id: 'bad', config: {} })]), { accepts: isReadableSession });
    expect(r).toEqual({ added: 1, updated: 0, kept: 0, skipped: 1 });
  });

  it('knows which sessions the modes can read', () => {
    expect(isReadableSession(session())).toBe(true);
    expect(isReadableSession(session({ modeId: 'checkout-drill', config: DEFAULT_DRILL_CONFIG, events: [{ type: 'answer', route: ['D20'] }, { type: 'undo' }] }))).toBe(true);
    expect(isReadableSession(session({ modeId: 'around-the-clock', config: aroundTheClock.defaultConfig }))).toBe(true);
    expect(isReadableSession(session({ modeId: 'bobs-27', config: bobs27.defaultConfig, events: [{ type: 'round', hits: 1 }] }))).toBe(true);
    expect(isReadableSession(session({ modeId: '121', config: oneTwentyOne.defaultConfig }))).toBe(true);
    // From a newer version of the app: kept, and shown once this device is updated.
    expect(isReadableSession(session({ modeId: 'halve-it', config: { x: 1 } }))).toBe(true);

    expect(isReadableSession(session({ config: {} }))).toBe(false);
    expect(isReadableSession(session({ modeId: 'checkout-drill', config: {} }))).toBe(false);
    expect(isReadableSession(session({ events: [{ type: 'dart' }] }))).toBe(false);
    expect(isReadableSession(session({ events: [{ type: 'dart', hit: 'T20', aim: 5 }] }))).toBe(false);
    expect(isReadableSession(session({ modeId: 'checkout-drill', config: DEFAULT_DRILL_CONFIG, events: [{ type: 'answer' }] }))).toBe(false);
  });
});

/** Expected visits worked out the slow, plain way: every state of every visit, iterated to a fixed point. */
function plainVisits(model: ThrowModel, outRule: OutRule, top: number): number[] {
  const min = outRule === 'straight' ? 1 : 2;
  const fin = (s: (typeof ALL_TARGETS)[number]) => (outRule === 'double' ? isDouble(s) : outRule === 'master' ? isDouble(s) || isTreble(s) : scoreOf(s) > 0);
  const aims = ALL_TARGETS.map((a) => {
    const o = model.outcomes(a).filter((x) => x.p > 1e-6);
    const total = o.reduce((t, x) => t + x.p, 0);
    return o.map((x) => ({ p: x.p / total, score: scoreOf(x.segment), fin: fin(x.segment) }));
  });
  const V: number[] = [];
  for (let start = min; start <= top; start++) {
    let x = 3;
    for (let it = 0; it < 5000; it++) {
      const memo = new Map<number, number>();
      const at = (r: number, d: number): number => {
        if (d === 0) return 1 + (r === start ? x : V[r]!);
        const k = r * 4 + d;
        const known = memo.get(k);
        if (known !== undefined) return known;
        let best = Infinity;
        for (const a of aims) {
          let v = 0;
          for (const o of a) {
            const next = r - o.score;
            v += o.p * (next === 0 && o.fin ? 1 : next < min ? 1 + x : at(next, d - 1));
          }
          if (v < best) best = v;
        }
        memo.set(k, best);
        return best;
      };
      const next = at(start, 3);
      const done = Math.abs(next - x) < 1e-11;
      x = next;
      if (done) break;
    }
    V[start] = x;
  }
  return V;
}

describe('Phase 31 – faster leg engine', () => {
  it.each<[string, ThrowModel, OutRule, number]>([
    ['double out', gaussianModel(9), 'double', 200],
    ['master out, your own scatter', ellipticalModel({ sx: 8, sy: 11, bx: 1, by: -3 }), 'master', 130],
    ['straight out', gaussianModel(9), 'straight', 130],
  ])('gives the values of a plain calculation (%s)', (_, model, outRule, top) => {
    const plain = plainVisits(model, outRule, top);
    const solver = legSolver(model, outRule);
    for (let s = outRule === 'straight' ? 1 : 2; s <= top; s++) expect(solver.visits(s), `${s}`).toBeCloseTo(plain[s]!, 7);
  }, 60_000);

  it('gives the same values whatever order scores are asked in, and ranks every aim by them', () => {
    const spec = { sx: 13, sy: 16, bx: 2, by: -4 };
    const solver = legSolver(ellipticalModel(spec));
    solver.visits(301);
    for (const [r, d, start] of [[301, 3, 301], [241, 2, 301], [181, 1, 301], [180, 2, 240], [140, 1, 260], [62, 1, 180], [40, 1, 100]] as const) {
      const ranked = solver.ranked(r, d, start);
      expect(ranked).toHaveLength(ALL_TARGETS.length);
      // Following the best aim is worth exactly what the ranking says.
      expect(solver.followValue([ranked[0]!.aim], r, d, start), `${r}/${d}`).toBeCloseTo(ranked[0]!.visits, 9);
    }
  }, 60_000);
});
