/** Phase 16 – the finish map: every finish 2–170 with how often you check it out, against what your scatter predicts. */
import { describe, expect, it } from 'vitest';
import { canFinish, checkoutSolver, gaussianModel } from '@dft/core';
import {
  DEFAULT_DRILL_CONFIG, DEFAULT_X01_CONFIG, MIN_MAP_VISITS, checkoutDrill, finishMap, mapPracticeWeights, mapRange, oneTwentyOne, x01,
  type StoredSession,
} from '@dft/modes';

const model = gaussianModel(17);

/** A board checkout drill at one score: `visits` rounds, the first `checkouts` checked out. */
function boardDrill(score: number, visits: number, checkouts: number): StoredSession {
  const fin = score === 50 ? 'Bull' : `D${score / 2}`;
  const events = Array.from({ length: visits }, (_, i) => (i < checkouts ? [{ type: 'dart', hit: fin }] : [{ type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }])).flat();
  return { modeId: checkoutDrill.id, config: { ...DEFAULT_DRILL_CONFIG, style: 'board', rounds: visits, source: { kind: 'fixed', score } }, events };
}

describe('Phase 16 – finish map', () => {
  it('has a cell for every score 2–170; scores without a 3-dart finish are marked', () => {
    const cells = finishMap([], model);
    expect(cells.map((c) => c.score)).toEqual(Array.from({ length: 169 }, (_, i) => i + 2));
    for (const c of cells) expect(c.finishable).toBe(canFinish(c.score, 3, 'double'));
    expect(cells.find((c) => c.score === 169)!.verdict).toBe('no-finish');
    expect(cells.find((c) => c.score === 40)!.verdict).toBe('none');
    expect(cells.find((c) => c.score === 40)!.expected).toBeCloseTo(checkoutSolver(model).pFinish(40, 3), 6);
  });

  it('counts checkout drills at the board, your own X01 visits and 121 visits', () => {
    // X01, 2 players: you (seat 0) check out 40 on the second visit; the other player's visit on 101 is not yours.
    const x01Session: StoredSession = {
      modeId: x01.id, seat: 0,
      config: { ...DEFAULT_X01_CONFIG, startScore: 101, players: ['You', 'Sam'] },
      events: [
        { type: 'dart', hit: 'T20' }, { type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'Miss' }, // you: 101 → 40
        { type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'S1' }, // Sam: 101 → 98
        { type: 'dart', hit: 'D20' }, // you: 40 → checkout
      ],
    };
    // 121 with three visits: 121 → T20 S1 D20 leaves 20; next visit D10 checks out.
    const ladder: StoredSession = {
      modeId: oneTwentyOne.id, config: { ...oneTwentyOne.defaultConfig, visits: 3 },
      events: [{ type: 'dart', hit: 'T20' }, { type: 'dart', hit: 'S1' }, { type: 'dart', hit: 'D20' }, { type: 'dart', hit: 'D10' }, { type: 'end' }],
    };
    const cells = finishMap([boardDrill(32, 4, 1), x01Session, ladder], model);
    const at = (n: number) => cells.find((c) => c.score === n)!;
    expect(at(32).board).toMatchObject({ visits: 4, checkouts: 1, trainer: 4 });
    expect(at(101).board).toMatchObject({ visits: 1, checkouts: 0, x01: 1 });
    expect(at(98).board.visits).toBe(0); // Sam's visit
    expect(at(40).board).toMatchObject({ visits: 1, checkouts: 1, x01: 1 });
    expect(at(121).board).toMatchObject({ visits: 1, checkouts: 0, ladder: 1 });
    expect(at(20).board).toMatchObject({ visits: 1, checkouts: 1, ladder: 1 });
  });

  it('calls a finish better or worse only when the difference is more than chance', () => {
    const at = (s: StoredSession[], n: number) => finishMap(s, model).find((c) => c.score === n)!;
    expect(at([boardDrill(40, 20, 16)], 40).verdict).toBe('better'); // 80% where ~40% is expected
    expect(at([boardDrill(40, 20, 2)], 40).verdict).toBe('worse'); // 10%
    expect(at([boardDrill(40, 20, 8)], 40).verdict).toBe('expected');
    expect(at([boardDrill(40, MIN_MAP_VISITS - 1, 0)], 40).verdict).toBe('few');
  });

  it('has a routes layer from the quiz (credit for close answers)', () => {
    const quiz: StoredSession = {
      modeId: checkoutDrill.id, config: { ...DEFAULT_DRILL_CONFIG, style: 'quiz', rounds: 3, source: { kind: 'fixed', score: 81 } },
      events: [{ type: 'answer', route: ['T19', 'D12'] }, { type: 'answer', route: ['T19', 'D12'] }, { type: 'answer', route: ['S1'] }],
    };
    const c = finishMap([quiz], model).find((x) => x.score === 81)!;
    expect(c.quiz.attempts).toBe(3);
    expect(c.quiz.credit).toBeCloseTo(2, 6);
    expect(c.board.visits).toBe(0);
  });

  it('sums a range and weights its practice toward the finishes you miss', () => {
    const cells = finishMap([boardDrill(40, 20, 2), boardDrill(32, 20, 16)], model);
    const r = mapRange(cells, 30, 40);
    expect(r).toMatchObject({ from: 30, to: 40, visits: 40, checkouts: 18 });
    expect(r.expected).toBeGreaterThan(0);
    const w = mapPracticeWeights(cells, 30, 40, 'board');
    expect(Object.keys(w).map(Number).every((n) => n >= 30 && n <= 40)).toBe(true);
    expect(w[40]!).toBeGreaterThan(w[32]!);
    expect(w[35]!).toBeGreaterThan(0); // unplayed finishes in the range still come up now and then
    expect(w[35]!).toBeLessThan(w[40]!);
  });
});
