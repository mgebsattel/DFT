/**
 * Phase 20 – simulated checkouts: you choose where to aim, your own scatter decides where the dart lands, and every
 * aim is graded against the best aim from that spot. The point is re-routing after a miss.
 */
import { describe, expect, it } from 'vitest';
import { D, S, T, gaussianModel, label, parseSegment } from '@dft/core';
import {
  BEST_AIM, DEFAULT_DRILL_CONFIG, checkoutDrill, computeInsights, doublesReport, finishMap, finishStats, replay, sampleSegment, simulatedDart,
  strategyOptions, thrownDarts, weeklyTrends,
  type CheckoutDrillConfig, type DrillEvent,
} from '@dft/modes';

const sim = (over: Partial<CheckoutDrillConfig> = {}): CheckoutDrillConfig =>
  ({ ...DEFAULT_DRILL_CONFIG, style: 'sim', rounds: 3, throwSigma: 12, source: { kind: 'fixed', score: 40 }, ...over }) as CheckoutDrillConfig;

/** Aim at `aims` one after another, letting the scatter decide each landing. */
function play(cfg: CheckoutDrillConfig, aims: string[]): DrillEvent[] {
  const events: DrillEvent[] = [];
  for (const aim of aims) {
    const st = replay(checkoutDrill, cfg, events);
    if (!st.current) break;
    events.push({ type: 'dart', hit: simulatedDart(st, aim), aim });
  }
  return events;
}

describe('Phase 20 – simulated checkouts', () => {
  it('samples landings in proportion to the throw model', () => {
    const model = gaussianModel(15);
    const n = 4000;
    const counts = new Map<string, number>();
    for (let i = 0; i < n; i++) {
      const hit = label(sampleSegment(model, D(16), (i + 0.5) / n));
      counts.set(hit, (counts.get(hit) ?? 0) + 1);
    }
    for (const o of model.outcomes(D(16)).slice(0, 4)) {
      expect(Math.abs((counts.get(label(o.segment)) ?? 0) / n - o.p)).toBeLessThan(0.01);
    }
  });

  it('is deterministic per seed, round and dart, so undo can not re-roll a miss', () => {
    const cfg = sim({ seed: 7 });
    const st = checkoutDrill.init(cfg);
    expect(simulatedDart(st, 'D20')).toBe(simulatedDart(checkoutDrill.init(cfg), 'D20'));
    const first = play(cfg, ['D20']);
    const again = replay(checkoutDrill, cfg, [...first, { type: 'undo' }]);
    expect(simulatedDart(again, 'D20')).toBe((first[0] as { hit: string }).hit);
    // Across many seeds the same aim lands in different places.
    const hits = new Set(Array.from({ length: 60 }, (_, i) => simulatedDart(checkoutDrill.init(sim({ seed: i, throwSigma: 20 })), 'D20')));
    expect(hits.size).toBeGreaterThan(2);
  });

  it('grades every aim against the best aim from that spot, and notes aims after a miss', () => {
    const cfg = sim({ rounds: 1 });
    const best = strategyOptions(cfg);
    expect(best.throwModel).toBeDefined();
    // First dart at S1 on 40 is a poor choice; the dart lands wherever, then aim D-whatever is best next.
    const events: DrillEvent[] = [{ type: 'dart', hit: 'S1', aim: 'S1' }, { type: 'dart', hit: 'S3', aim: 'D19' }, { type: 'dart', hit: 'D18', aim: 'D18' }];
    const st = replay(checkoutDrill, cfg, events);
    const round = st.history[0]!;
    expect(round.outcome).toBe('checked-out');
    const d = round.decisions!;
    expect(d).toHaveLength(3);
    expect(d[0]!.aim).toBe('S1');
    expect(d[0]!.best).toBe('D20');
    expect(d[0]!.credit).toBeLessThan(0.9);
    expect(d[0]!.afterMiss).toBe(false);
    expect(d[1]!.afterMiss).toBe(false); // S1 hit what it aimed at
    expect(d[2]!.afterMiss).toBe(true); // D19 landed in S3
    expect(d[2]!.aim).toBe(d[2]!.best);
    expect(d[2]!.credit).toBe(1);
    const sum = checkoutDrill.summary(st);
    expect(sum.aims).toEqual({ decisions: 3, best: expect.any(Number), afterMiss: 1, afterMissBest: 1, credit: expect.any(Number) });
    expect(sum.aims!.best).toBeGreaterThanOrEqual(1);
  });

  it('works for 6-dart finishes: setting up counts as a decision too', () => {
    const cfg = sim({ visits: 2, source: { kind: 'fixed', score: 200 }, rounds: 1 });
    const st = replay(checkoutDrill, cfg, play(cfg, ['T20', 'T20', 'T20']));
    expect(st.current?.visit ?? 2).toBe(2);
    const decisions = st.current ? st.current.decisions! : st.history[0]!.decisions!;
    expect(decisions.length).toBe(3);
    for (const x of decisions) expect(parseSegment(x.best)).not.toBeNull();
  });

  it('keeps simulated darts out of your real stats, scatter fit and finish map', () => {
    const cfg = sim({ rounds: 2 });
    const events = play(cfg, ['D20', 'D10', 'D5', 'D20', 'D10', 'D5']);
    const session = { id: 'sim1', modeId: checkoutDrill.id, config: cfg, events, updatedAt: 1 };
    expect(thrownDarts(session)).toHaveLength(0);
    expect(finishStats([{ config: cfg, events }])).toEqual({});
    expect(finishMap([session], gaussianModel(12)).filter((c) => c.board.visits || c.quiz.attempts)).toHaveLength(0);
    // Every analysis gives the same answer with or without the simulated session.
    const t = Date.parse('2026-12-14T12:00:00Z');
    const real = { id: 'b1', modeId: checkoutDrill.id, createdAt: t, updatedAt: t, config: { ...cfg, style: 'board' }, events: [{ type: 'dart', hit: 'D20', aim: 'D20' }] };
    const withSim = [real, { ...session, createdAt: t }];
    const model = gaussianModel(12);
    const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    expect(doublesReport(withSim, model)).toEqual(doublesReport([real], model));
    // The week still lists the session (it is training), but nothing measured changes.
    const measured = (ss: typeof withSim) => weeklyTrends(ss, { today: '2026-12-17', dayOf, model, weeks: 4 }).map(({ sessions: _, ...w }) => w);
    expect(measured(withSim)).toEqual(measured([real]));
    const insights = (ss: typeof withSim) => { const { sessions: _, ...rest } = computeInsights(ss, { sigma: 12 }); return rest; };
    expect(insights(withSim)).toEqual(insights([real]));
  });

  it('rates the hint (the plan) as the best aim', () => {
    for (const [score, darts, visits] of [[40, 3, 1], [57, 3, 1], [81, 3, 1], [100, 3, 1], [121, 3, 1], [170, 3, 1], [36, 1, 1], [61, 2, 1], [107, 2, 1], [200, 3, 2]] as const) {
      const cfg = sim({ source: { kind: 'fixed', score }, dartsPerVisit: darts, visits });
      const st = checkoutDrill.init(cfg);
      const aim = checkoutDrill.plan(st)![0]!;
      const graded = replay(checkoutDrill, cfg, [{ type: 'dart', hit: 'Miss', aim }] as DrillEvent[]);
      const d = (graded.current?.decisions ?? graded.history[0]!.decisions)![0]!;
      expect(d.credit, `${score} with ${darts} darts: hint ${aim}, best ${d.best}`).toBeGreaterThanOrEqual(BEST_AIM);
    }
  });

  it('only scores aims that are on the board', () => {
    const st = checkoutDrill.init(sim());
    expect(() => simulatedDart(st, 'Miss')).toThrow();
    expect(parseSegment(simulatedDart(st, label(T(20))))).not.toBeNull();
    expect(parseSegment(simulatedDart(st, label(S(5))))).not.toBeNull();
  });

  it('with no finish this visit, compares aims by the finish they leave (not 0% vs 0%)', () => {
    const cfg = sim({ rounds: 1, source: { kind: 'fixed', score: 58 }, dartsPerVisit: 1 }); // one dart from 58: nothing finishes
    const st = replay(checkoutDrill, cfg, [{ type: 'dart', hit: 'S10', aim: 'T6' }] as DrillEvent[]);
    const d = st.history[0]!.decisions![0]!;
    expect(d.p).toBeUndefined();
    expect(d.next).toBeGreaterThan(0);
    expect(d.bestNext).toBeGreaterThan(d.next!);
    expect(d.credit).toBeLessThan(BEST_AIM);
    expect(d.leave).toBe(40);
    expect(d.bestLeave).not.toBeNull();
    // A finishable spot keeps the this-visit comparison.
    const fin = replay(checkoutDrill, sim({ rounds: 1, source: { kind: 'fixed', score: 40 } }), [{ type: 'dart', hit: 'S20', aim: 'S20' }] as DrillEvent[]);
    expect(fin.history[0]?.decisions?.[0]?.p ?? fin.current?.decisions?.[0]?.p).toBeGreaterThan(0);
  });
});
