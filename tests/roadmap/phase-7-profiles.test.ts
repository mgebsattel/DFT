/** Phase 7 – profiles and insights. */
import { describe, expect, it } from 'vitest';
import { D, aimPoint, gaussianModel, label, parseSegment } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_SETUP_CONFIG, DEFAULT_X01_CONFIG, checkoutDrill, computeInsights, x01Stats,
  type CheckoutDrillConfig, type DrillEvent, type InsightSession, type SetupDrillConfig, type X01Config, type X01Event,
} from '@dft/modes';
import {
  DEFAULT_PROFILE_ID, createMemoryRepositories, exportBundle, importBundle, scopeToProfile, type SessionRecord,
} from '@dft/storage';

const session = (id: string, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id, modeId: 'checkout-drill', config: {}, events: [], createdAt: 1, updatedAt: 1, finished: false, summary: null, ...extra,
});

/** X01 session from a list of visits (labels); one player unless `cfg` says otherwise. */
function x01Session(id: string, visits: string[][], cfg: Partial<X01Config> = {}, createdAt = 1, at?: (i: number) => { x: number; y: number }): InsightSession {
  const config: X01Config = { ...DEFAULT_X01_CONFIG, players: ['You'], hints: true, ...cfg };
  const events = visits.flat().map((hit, i): X01Event => ({ type: 'dart', hit, ...(at ? { at: at(i) } : {}) }));
  return { id, modeId: 'x01', config, createdAt, events };
}

/** A board checkout drill played dart by dart: `decide(aim, attemptNo)` says what the dart hit. */
function boardDrill(score: number, darts: number, decide: (aim: string, n: number) => string): InsightSession {
  const config: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: null, seed: 1, source: { kind: 'fixed', score } };
  let state = checkoutDrill.init(config);
  const tries = new Map<string, number>();
  const events: DrillEvent[] = [];
  for (let i = 0; i < darts; i++) {
    const aim = checkoutDrill.plan(state)![0]!;
    const n = tries.get(aim) ?? 0;
    tries.set(aim, n + 1);
    const e: DrillEvent = { type: 'dart', hit: decide(aim, n) };
    events.push(e);
    state = checkoutDrill.apply(state, e);
  }
  return { id: `drill-${score}`, modeId: 'checkout-drill', config, events, createdAt: 1 };
}
const single = (aim: string) => { const s = parseSegment(aim)!; return s.number !== null ? `S${s.number}` : '25'; };

describe('Phase 7 – profiles and insights', () => {
  it('keeps sessions and settings apart per profile; existing data belongs to the first profile', async () => {
    const repos = createMemoryRepositories();
    await repos.sessions.save(session('old')); // saved before profiles existed
    const sam = await repos.profiles.create('Sam');
    const me = scopeToProfile(repos, DEFAULT_PROFILE_ID);
    const samView = scopeToProfile(repos, sam.id);
    await samView.sessions.save(session('s1'));
    expect((await me.sessions.list()).map((s) => s.id)).toEqual(['old']);
    expect((await samView.sessions.list()).map((s) => s.id)).toEqual(['s1']);
    expect(await me.sessions.get('s1')).toBeUndefined();
    // Settings are per profile.
    await samView.settings.save({ ...(await samView.settings.load()), favouriteDoubles: [8] });
    expect((await me.settings.load()).favouriteDoubles).toEqual([]);
    expect((await samView.settings.load()).favouriteDoubles).toEqual([8]);
    // The active profile is remembered; the first profile can be renamed but not removed.
    await repos.profiles.setActive(sam.id);
    expect(await repos.profiles.active()).toBe(sam.id);
    await repos.profiles.rename(DEFAULT_PROFILE_ID, 'Max');
    expect((await repos.profiles.list()).map((p) => p.name)).toEqual(['Max', 'Sam']);
    await expect(repos.profiles.remove(DEFAULT_PROFILE_ID)).rejects.toThrow();
    // Removing a profile removes its own sessions and settings.
    await repos.profiles.remove(sam.id);
    expect((await repos.sessions.list()).map((s) => s.id)).toEqual(['old']);
    expect(await repos.profiles.active()).toBe(DEFAULT_PROFILE_ID);
  });

  it('counts an X01 game between two profiles for both, each from their own darts', async () => {
    const repos = createMemoryRepositories();
    const sam = await repos.profiles.create('Sam');
    const config: X01Config = { ...DEFAULT_X01_CONFIG, players: ['Max', 'Sam'], profiles: [DEFAULT_PROFILE_ID, sam.id] };
    const events = ['T20', 'T20', 'T20', 'S1', 'S1', 'S1'].map((hit) => ({ type: 'dart', hit }));
    await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.save(session('g', { modeId: 'x01', config, events }));
    const [mine] = await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.list();
    const [theirs] = await scopeToProfile(repos, sam.id).sessions.list();
    expect(mine!.seat).toBe(0);
    expect(theirs!.seat).toBe(1);
    expect(x01Stats([mine as never]).points).toBe(180);
    expect(x01Stats([theirs as never]).points).toBe(3);
    // The seat is a view of the session, never stored.
    await scopeToProfile(repos, sam.id).sessions.save(theirs!);
    expect((await repos.sessions.get('g'))!.seat).toBeUndefined();
  });

  it('exports one profile or all of them, and imports profiles too', async () => {
    const a = createMemoryRepositories();
    const sam = await a.profiles.create('Sam');
    await scopeToProfile(a, DEFAULT_PROFILE_ID).sessions.save(session('m'));
    await scopeToProfile(a, sam.id).sessions.save(session('s'));
    const one = await exportBundle(scopeToProfile(a, sam.id));
    expect(one.sessions.map((s) => s.id)).toEqual(['s']);
    const all = await exportBundle(a, { allProfiles: true });
    expect(all.sessions.map((s) => s.id).sort()).toEqual(['m', 's']);
    const b = createMemoryRepositories();
    const r = await importBundle(b, all);
    expect(r.profiles).toBe(1);
    expect((await b.profiles.list()).map((p) => p.name)).toContain('Sam');
    expect((await scopeToProfile(b, sam.id).sessions.list()).map((s) => s.id)).toEqual(['s']);
  });

  it('compares your hit rate on each double with what your scatter predicts, and suggests favourites', () => {
    const sigma = 17;
    const expected = gaussianModel(sigma).p(D(16), D(16));
    // At 32: D16 hit far above the model, D8 never hit, other targets at their single.
    const drill = boardDrill(32, 150, (aim, n) => {
      if (aim === 'D16') return Math.floor((n + 1) * (expected + 0.25)) > Math.floor(n * (expected + 0.25)) ? 'D16' : 'S16';
      return single(aim);
    });
    const ins = computeInsights([drill], { sigma });
    const d16 = ins.targets.find((t) => t.aim === 'D16')!;
    const d8 = ins.targets.find((t) => t.aim === 'D8')!;
    expect(d16.rate).toBeGreaterThan(d16.expected);
    expect(d16.verdict).toBe('better');
    expect(d8.verdict).toBe('worse');
    expect(ins.suggestedFavourites).toContain(16);
    expect(ins.suggestedFavourites).not.toContain(8);
    expect(ins.suggestions.some((s) => /D8/.test(s.text))).toBe(true);
  });

  it('measures what route and set-up choices cost, in visits', () => {
    const quiz: CheckoutDrillConfig = { ...DEFAULT_DRILL_CONFIG, style: 'quiz', rounds: null, source: { kind: 'fixed', score: 100 } };
    const setup: SetupDrillConfig = { ...DEFAULT_SETUP_CONFIG, min: 200, max: 200, includeBogeys: false, rounds: null };
    const ok = computeInsights([{ id: 'a', modeId: 'checkout-drill', config: quiz, events: [{ type: 'answer', route: ['T20', 'D20'] }], createdAt: 1 }], { sigma: 11 });
    const worse = computeInsights([
      { id: 'b', modeId: 'checkout-drill', config: quiz, events: [{ type: 'answer', route: ['S20', 'T16', 'D16'] }], createdAt: 1 },
      { id: 'c', modeId: 'setup-drill', config: setup, events: [{ type: 'answer', aims: ['S1', 'S1', 'S1'] }], createdAt: 1 },
    ], { sigma: 11 });
    expect(ok.decisions!.count).toBe(1);
    expect(ok.decisions!.visitsLost).toBeLessThan(0.02);
    expect(worse.decisions!.checkout.count).toBe(1);
    expect(worse.decisions!.setup.count).toBe(1);
    expect(worse.decisions!.visitsLost).toBeGreaterThan(0.1);
    expect(worse.decisions!.worst[0]!.score).toBe(200); // S1 S1 S1 from 200 is the costliest choice
  });

  it('splits legs into scoring and finishing and compares both with a player of your level', () => {
    // 501: 180, 180 → 141; 60 → 81; S1 ×3 → 78; T18 D12 checks out. 14 darts.
    const leg = [['T20', 'T20', 'T20'], ['T20', 'T20', 'T20'], ['S20', 'S20', 'S20'], ['S1', 'S1', 'S1'], ['T18', 'D12']];
    const ins = computeInsights([x01Session('a', leg), x01Session('b', leg)], { sigma: 17 });
    const legs = ins.legs!;
    expect(legs.won).toBe(2);
    expect(legs.yours.dartsPerLeg).toBe(14);
    expect(legs.yours.scoringDarts).toBe(6); // darts thrown above 170
    expect(legs.yours.finishingDarts).toBe(8);
    expect(legs.expected.dartsPerLeg).toBeGreaterThan(20); // a club player needs far more
    expect(legs.expected.scoringDarts + legs.expected.finishingDarts).toBeCloseTo(legs.expected.dartsPerLeg, 0);
  });

  it('reports checkout rates by range, bogey leaves, warm-up and pressure', () => {
    // 501 → 321 → 169 (a bogey) → 40 → checked out with the second dart.
    const v = [['T20', 'T20', 'T20'], ['T20', 'T20', 'D16'], ['T20', 'T19', 'S12'], ['S20', 'D10']];
    const ins = computeInsights([x01Session('a', v)], { sigma: 17 });
    const low = ins.finishing.ranges.find((r) => r.label === '2–40')!;
    expect(low.visits).toBe(1);
    expect(low.checkouts).toBe(1);
    expect(ins.finishing.bogeyLeaves).toBe(1);
    expect(ins.pressure).toBeNull(); // nobody to put you under pressure
    // Warm-up: the first 9 darts of a session at T20 all miss, later ones hit a third of the time.
    const warmup = [1, 2, 3].map((i) => x01Session(`w${i}`, [
      ['S5', 'S5', 'S5'], ['S5', 'S5', 'S5'], ['S5', 'S5', 'S5'],
      ['T20', 'S20', 'S20'], ['T20', 'S20', 'S20'], ['T20', 'S20', 'S20'], ['T20', 'S20', 'S20'], ['T20', 'S20', 'S20'],
    ], { startScore: 1001 }, i));
    const w = computeInsights(warmup, { sigma: 17 }).warmup;
    // Judged like the Session curve since phase 40: 27 darts at the start are too few to say.
    expect(w.verdict).toBe('few');
    // Pressure: your visit when the opponent is on a finish.
    const duel = x01Session('d', [['S1', 'S1', 'S1'], ['S1', 'S1', 'S1'], ['T20', 'T20', 'S18'], ['T20', 'T20', 'T20'], ['S20', 'D20']],
      { players: ['You', 'Opp'], startScore: 201 });
    const p = computeInsights([duel], { sigma: 17 }).pressure!;
    expect(p.visits).toBe(1);
    expect(p.checkoutRate).toBe(1);
    expect(p.normal.visits).toBe(2);
  });

  it('turns misses into patterns and a weekly trend', () => {
    const week = 7 * 24 * 3600 * 1000;
    const v = [['T20', 'T20', 'T20'], ['T20', 'T20', 'D16'], ['T20', 'T19', 'S12'], ['S20', 'D10']];
    const ins = computeInsights([x01Session('a', v, {}, 1), x01Session('b', v, {}, 1 + 3 * week)], { sigma: 17 });
    expect(ins.trend.length).toBe(2);
    expect(ins.trend[0]!.average).toBeGreaterThan(0);
    // 30 darts tapped on the board at T20 (1001 start, hint T20 throughout): 6 mm low, spread up/down.
    const t20 = aimPoint(parseSegment('T20')!);
    const visits = Array.from({ length: 10 }, () => ['S20', 'S20', 'S20']);
    const tapped = x01Session('p', visits, { startScore: 1001 }, 1, (i) => ({ x: t20.x + ((i % 3) - 1), y: t20.y - 6 + ((i % 5) - 2) * 4 }));
    const m = computeInsights([tapped], { sigma: 17 }).misses!;
    expect(m.positioned).toBe(30);
    expect(m.axis).toBe('vertical');
    expect(m.spec.by).toBeLessThan(-4);
    expect(m.perTarget.find((t) => t.aim === 'T20')!.by).toBeLessThan(-4);
    expect(label(parseSegment('T20')!)).toBe('T20');
  });
});

describe('Phase 7 – profiles: sharing and importing safely', () => {
  it('leaving a shared game from a joined profile keeps it for the owner; removing the owner hands it on', async () => {
    const repos = createMemoryRepositories();
    const sam = await repos.profiles.create('Sam');
    const ann = await repos.profiles.create('Ann');
    const config: X01Config = { ...DEFAULT_X01_CONFIG, players: ['Max', 'Sam'], profiles: [DEFAULT_PROFILE_ID, sam.id] };
    await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.save(session('g', { modeId: 'x01', config }));
    await scopeToProfile(repos, sam.id).sessions.remove('g');
    expect((await scopeToProfile(repos, sam.id).sessions.list())).toEqual([]);
    expect((await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.list()).map((s) => s.id)).toEqual(['g']);
    // Ann owns a game with Sam in it; removing Ann gives it to Sam.
    const annGame: X01Config = { ...DEFAULT_X01_CONFIG, players: ['Ann', 'Sam'], profiles: [ann.id, sam.id] };
    await scopeToProfile(repos, ann.id).sessions.save(session('a', { modeId: 'x01', config: annGame }));
    await repos.profiles.remove(ann.id);
    const [kept] = await scopeToProfile(repos, sam.id).sessions.list();
    expect(kept!.id).toBe('a');
    expect(kept!.seat).toBe(1);
  });

  it('imports merge against every profile and keep owners, whoever is active', async () => {
    const repos = createMemoryRepositories();
    const sam = await repos.profiles.create('Sam');
    await scopeToProfile(repos, sam.id).sessions.save(session('s', { updatedAt: 10 }));
    await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.save(session('m', { updatedAt: 10 }));
    // An older copy of Sam's session, imported while Me is active (the app imports through all sessions).
    const older = { format: 'dft-export', version: 1, exportedAt: 1, sessions: [session('s', { updatedAt: 5, profileId: sam.id })] } as const;
    const r = await importBundle({ ...repos, settings: scopeToProfile(repos, DEFAULT_PROFILE_ID).settings }, older as never);
    expect(r.kept).toBe(1);
    expect((await repos.sessions.get('s'))!.updatedAt).toBe(10);
    // A pre-profile export (no owners) imported while Sam is active stays with the first profile.
    const legacy = { format: 'dft-export', version: 1, exportedAt: 1, sessions: [session('m', { updatedAt: 20 }), session('n')] } as const;
    await importBundle({ ...repos, settings: scopeToProfile(repos, sam.id).settings }, legacy as never);
    expect((await scopeToProfile(repos, DEFAULT_PROFILE_ID).sessions.list()).map((s) => s.id).sort()).toEqual(['m', 'n']);
    expect((await scopeToProfile(repos, sam.id).sessions.list()).map((s) => s.id)).toEqual(['s']);
  });
});
