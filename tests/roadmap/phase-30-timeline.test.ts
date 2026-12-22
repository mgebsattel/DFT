/**
 * Phase 30 – the X01 leg timeline: the score each player has left after every visit of a leg, so you can see who led,
 * where a leg turned and how the finish went.
 */
import { describe, expect, it } from 'vitest';
import { legTimelines, replay, x01, type X01Config, type X01Event } from '@dft/modes';

const cfg = (o: Partial<X01Config> = {}): X01Config => ({
  startScore: 501, inRule: 'straight', outRule: 'double', players: ['You', 'Sam'], legsToWinSet: 1, setsToWin: 1, hints: false, ...o,
});
const d = (...hits: string[]): X01Event[] => hits.map((hit) => ({ type: 'dart', hit }));
const t = (total: number, darts?: 1 | 2 | 3): X01Event => ({ type: 'visit', total, ...(darts ? { darts } : {}) });
const play = (c: X01Config, events: X01Event[]) => replay(x01, c, events);

describe('Phase 30 – leg timeline', () => {
  it('follows each player visit by visit, with darts thrown and the score left', () => {
    const s = play(cfg({ startScore: 101 }), [...d('T20', 'S1', 'S1'), ...d('S20', 'S20', 'S20'), ...d('S19', 'D10')]);
    const [leg] = legTimelines(s);
    expect(leg!.leg).toBe(0);
    expect(leg!.start).toBe(101);
    expect(leg!.starter).toBe(0);
    expect(leg!.winner).toBe(0);
    const [you, sam] = leg!.lines;
    expect(you!.name).toBe('You');
    expect(you!.steps.map((x) => [x.darts, x.remaining, x.scored, x.result])).toEqual([[3, 39, 62, 'done'], [5, 0, 39, 'checkout']]);
    expect(you!.steps[1]!.hits).toEqual(['S19', 'D10']);
    expect(sam!.steps.map((x) => [x.darts, x.remaining])).toEqual([[3, 41]]);
  });

  it('keeps a bust flat and counts its darts', () => {
    const s = play(cfg({ startScore: 40, players: ['You'] }), [...d('S20', 'S19'), ...d('D20')]);
    const steps = legTimelines(s)[0]!.lines[0]!.steps;
    expect(steps.map((x) => [x.darts, x.remaining, x.scored, x.result])).toEqual([[2, 40, 0, 'bust'], [3, 0, 40, 'checkout']]);
  });

  it('moves a visit entered as its total by its darts', () => {
    const s = play(cfg({ startScore: 141, players: ['You'] }), [t(100), t(41, 2)]);
    const steps = legTimelines(s)[0]!.lines[0]!.steps;
    expect(steps.map((x) => [x.darts, x.remaining, x.hits.length])).toEqual([[3, 41, 0], [5, 0, 0]]);
  });

  it('keeps legs apart and follows who starts each leg', () => {
    // Leg 1: You start and win; leg 2: Sam starts and wins.
    const s = play(cfg({ startScore: 40, legsToWinSet: 2 }), [...d('D20'), ...d('S1', 'S1', 'S1'), ...d('S20', 'S10', 'S5'), ...d('S17', 'D10')]);
    const legs = legTimelines(s);
    expect(legs.map((l) => [l.leg, l.starter, l.winner])).toEqual([[0, 0, 0], [1, 1, 1]]);
    expect(legs[1]!.lines[0]!.steps.map((x) => x.remaining)).toEqual([5]);
    expect(legs[1]!.lines[1]!.steps.map((x) => x.remaining)).toEqual([37, 0]);
  });

  it('shows an unfinished leg up to the last finished visit', () => {
    const s = play(cfg(), [...d('T20', 'T20', 'T20'), ...d('S20', 'S20', 'S20'), ...d('T19')]);
    const [leg] = legTimelines(s);
    expect(leg!.winner).toBeNull();
    expect(leg!.lines[0]!.steps.map((x) => x.remaining)).toEqual([321]);
    expect(leg!.lines[1]!.steps.map((x) => x.remaining)).toEqual([441]);
  });

  it('stays at the start until a player gets in (double in)', () => {
    const s = play(cfg({ inRule: 'double', players: ['You'] }), d('T20', 'S20', 'D20', 'S20', 'S20', 'S20'));
    expect(legTimelines(s)[0]!.lines[0]!.steps.map((x) => x.remaining)).toEqual([461, 401]);
    const none = play(cfg({ inRule: 'double', players: ['You'] }), d('T20', 'S20', 'S5'));
    expect(none.visits[0]!.result).toBe('done');
    expect(legTimelines(none)[0]!.lines[0]!.steps.map((x) => x.remaining)).toEqual([501]);
  });

  it('counts the rounds each player was ahead and how often the lead changed', () => {
    // Round 1: You 441 v Sam 401 (Sam ahead). Round 2: You 261 v Sam 341 (You). Round 3: You 201 v 201 (level).
    // Round 4: You 141 v Sam 61 (Sam).
    const s = play(cfg(), [
      ...d('S20', 'S20', 'S20'), ...d('T20', 'S20', 'S20'),
      ...d('T20', 'T20', 'T20'), ...d('S20', 'S20', 'S20'),
      ...d('S20', 'S20', 'S20'), ...d('T20', 'T20', 'S20'),
      ...d('S20', 'S20', 'S20'), ...d('T20', 'T20', 'S20'),
    ]);
    const [leg] = legTimelines(s);
    expect(leg!.rounds.map((r) => r.leader)).toEqual([1, 0, null, 1]);
    expect(leg!.ahead).toEqual([1, 2]);
    expect(leg!.leadChanges).toBe(2);
  });

  it('counts the checkout round for the winner when the other player never threw it', () => {
    const s = play(cfg({ startScore: 81 }), [...d('S20', 'S20', 'S20'), ...d('S20', 'S20', 'S20'), ...d('S1', 'D10')]);
    const [leg] = legTimelines(s);
    expect(leg!.rounds.map((r) => r.leader)).toEqual([null, 0]);
    expect(leg!.rounds[1]!.remaining).toEqual([0, 21]);
    expect(leg!.ahead).toEqual([1, 0]);
    expect(leg!.leadChanges).toBe(0);
  });

  it('has no rounds to compare for one player', () => {
    const s = play(cfg({ startScore: 40, players: ['You'] }), d('D20'));
    const [leg] = legTimelines(s);
    expect(leg!.rounds.map((r) => r.leader)).toEqual([null]);
    expect(leg!.ahead).toEqual([0]);
  });
});
