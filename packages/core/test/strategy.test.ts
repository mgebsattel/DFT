import { describe, expect, it } from 'vitest';
import {
  BULL, D, S, T,
  bestRoute, customProfile, distinctRanked, explain, formatRoute, judgeRoute, minDartsToFinish,
  rankRoutes, routeShapeKey, throwDart, adviseSetup, judgeSetup, label, type Route,
} from '../src';

const fmt = (r: Route | null) => (r ? formatRoute(r) : null);

describe('ranking invariants (standard profile, 3 darts, double out)', () => {
  it('even scores 2–40 go straight at the double', () => {
    for (let n = 2; n <= 40; n += 2) expect(fmt(bestRoute(n, 3)), `score ${n}`).toBe(`D${n / 2}`);
  });

  it('odd scores 3–39 set up with a single, then a double (never a treble or bull)', () => {
    for (let n = 3; n <= 39; n += 2) {
      const r = bestRoute(n, 3)!;
      expect(r.map((s) => s.ring), `score ${n}: ${fmt(r)}`).toEqual(['S', 'D']);
    }
  });

  it('41–60 is single + double whenever the chart says so (no treble set-ups like 53 → T7 D16)', () => {
    for (const [n, route] of [[53, 'S13 D20'], [54, 'S14 D20'], [59, 'S19 D20'], [60, 'S20 D20']] as const) {
      expect(fmt(bestRoute(n, 3)), `score ${n}`).toBe(route);
    }
  });

  it('never recommends more darts than needed from 41 to 170', () => {
    for (let n = 41; n <= 170; n++) {
      const best = bestRoute(n, 3);
      if (!best) continue;
      expect(best.length, `score ${n}: ${fmt(best)}`).toBe(minDartsToFinish(n));
    }
  });

  it('recommends a route for every finishable score', () => {
    for (let n = 2; n <= 170; n++) expect(bestRoute(n, 3) !== null, `score ${n}`).toBe(minDartsToFinish(n) <= 3);
  });

  it('matches well-known checkouts', () => {
    expect(fmt(bestRoute(32, 3))).toBe('D16');
    expect(fmt(bestRoute(40, 3))).toBe('D20');
    expect(fmt(bestRoute(60, 3))).toBe('S20 D20');
    expect(fmt(bestRoute(81, 3))).toBe('T19 D12');
    expect(fmt(bestRoute(100, 3))).toBe('T20 D20');
    expect(fmt(bestRoute(170, 3))).toBe('T20 T20 Bull');
  });

  it('is deterministic', () => {
    expect(rankRoutes(99, 3).map((r) => fmt(r.route))).toEqual(rankRoutes(99, 3, { profile: customProfile({}) }).map((r) => fmt(r.route)));
  });
});

describe('re-planning', () => {
  it('62 with 2 darts → T10 D16', () => {
    expect(fmt(bestRoute(62, 2))).toBe('T10 D16');
  });

  it('re-plans after a dart misses its target', () => {
    const step = throwDart(81, 3, S(19));
    expect(step.result).toEqual({ kind: 'continue', remaining: 62 });
    expect(step.dartsLeft).toBe(2);
    expect(fmt(step.next!.recommended!.route)).toBe('T10 D16');
  });

  it('reports finishes and busts', () => {
    expect(throwDart(32, 1, D(16)).result.kind).toBe('finished');
    expect(throwDart(32, 3, T(20)).result.kind).toBe('bust');
    expect(throwDart(32, 3, T(20)).next).toBeNull();
  });
});

describe('explanations', () => {
  it('gives reasons generated from the score difference', () => {
    const e = explain(81, 3);
    expect(fmt(e.recommended!.route)).toBe('T19 D12');
    expect(e.reasons.length).toBeGreaterThan(0);
    expect(e.reasons.every((r) => r.advantage > 0 && r.text.length > 0)).toBe(true);
    expect(e.recommended!.total).toBeGreaterThanOrEqual(e.alternatives[0]!.total);
  });

  it('miss tree shows S19 on 81 leaving 62 → T10 D16', () => {
    const branch = explain(81, 3).missTree.find((b) => b.dartIndex === 0 && b.outcome.segment === S(19));
    expect(branch).toMatchObject({ leave: 62, dartsLeftAfter: 2, result: 'on-finish' });
    expect(fmt(branch!.replan)).toBe('T10 D16');
  });

  it('alternatives never repeat the same darts in another order', () => {
    const keys = explain(100, 3, {}, 20).alternatives.map((a) => routeShapeKey(a.route));
    expect(new Set(keys).size).toBe(keys.length);
    expect(distinctRanked(rankRoutes(100, 3)).length).toBeLessThan(rankRoutes(100, 3).length);
  });

  it('handles scores without a checkout', () => {
    const e = explain(169, 3);
    expect(e.recommended).toBeNull();
    expect(e.reasons).toEqual([]);
  });
});

describe('judging a player route', () => {
  it('accepts the recommendation', () => {
    expect(judgeRoute([T(19), D(12)], 81)).toMatchObject({ legal: true, rank: 1, isRecommended: true });
  });

  it('ranks a worse legal route and explains why', () => {
    const v = judgeRoute([T(15), D(18)], 81);
    expect(v.legal).toBe(true);
    expect(v.rank).toBeGreaterThan(1);
    expect(v.reasons.length).toBeGreaterThan(0);
  });

  it('rejects routes that do not check out', () => {
    expect(judgeRoute([T(20), D(20)], 81).legal).toBe(false);
    expect(judgeRoute([T(20), T(20), BULL], 170, 2).legal).toBe(false);
  });
});

describe('profiles', () => {
  it('favourite doubles pull more recommendations onto that double', () => {
    const endsOn = (r: Route | null, n: number) => !!r && r[r.length - 1] === D(n);
    const count = (fav: number[]) => {
      const profile = customProfile({ favouriteDoubles: fav });
      let c = 0;
      for (let n = 41; n <= 170; n++) if (endsOn(bestRoute(n, 3, { profile }), 20)) c++;
      return c;
    };
    expect(count([20])).toBeGreaterThan(count([]));
  });
});

describe('setup advice invariants', () => {
  const starts = [...Array.from({ length: 130 }, (_, i) => 171 + i), 159, 162, 163, 165, 166, 168, 169];
  it('never shows a runner-up better than the advice unless it is marked a close call', () => {
    for (const n of starts) {
      for (const st of adviseSetup(n).steps) {
        if (st.runnerUp && st.runnerUp.value > st.value) expect(st.closeCall, `${n}: ${st.remaining}`).toBe(true);
      }
    }
  });
  it('accepts a close-call alternative in the quiz when it is as good', () => {
    const a = adviseSetup(237);
    expect(a.aims.map(label).join(' ')).toBe('T20 T20 T20');
    const alt = judgeSetup([T(20), T(20), BULL], 237);
    expect(alt.leave).toBe(67);
    expect(alt.isRecommended).toBe(true); // Bull from 117 is a close call, so this counts as spot on
    expect(judgeSetup([T(20), T(20), T(19)], 237).isRecommended).toBe(false); // 60 left: a worse leave
  });
});
