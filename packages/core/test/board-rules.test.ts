import { describe, expect, it } from 'vitest';
import {
  ALL_TARGETS, BULL, D, MISS, OUTER_BULL, S, T,
  applyDart, isFinishingSegment, label, neighbours, parseSegment, parseSegments, scoreOf, segmentDistance,
} from '../src';

describe('segments', () => {
  it('has 62 distinct aimable targets', () => {
    expect(ALL_TARGETS).toHaveLength(62);
    expect(new Set(ALL_TARGETS).size).toBe(62);
  });

  it('scores segments', () => {
    expect(scoreOf(T(20))).toBe(60);
    expect(scoreOf(D(16))).toBe(32);
    expect(scoreOf(S(7))).toBe(7);
    expect(scoreOf(OUTER_BULL)).toBe(25);
    expect(scoreOf(BULL)).toBe(50);
    expect(scoreOf(MISS)).toBe(0);
  });

  it('interns segments so identity comparison works', () => {
    expect(T(20)).toBe(T(20));
    expect(parseSegment('t20')).toBe(T(20));
  });

  it('round-trips labels through the parser', () => {
    for (const t of ALL_TARGETS) expect(parseSegment(label(t))).toBe(t);
    expect(parseSegment('Miss')).toBe(MISS);
  });

  it('parses common input forms', () => {
    expect(parseSegment('5')).toBe(S(5));
    expect(parseSegment('50')).toBe(BULL);
    expect(parseSegment('bull')).toBe(BULL);
    expect(parseSegment('25')).toBe(OUTER_BULL);
    expect(parseSegment('T21')).toBeNull();
    expect(parseSegment('X5')).toBeNull();
    expect(parseSegments('T20, T20 -> Bull')).toEqual([T(20), T(20), BULL]);
    expect(parseSegments('T20 nonsense')).toBeNull();
  });
});

describe('board layout', () => {
  it('knows the neighbours', () => {
    expect(neighbours(20)).toEqual([5, 1]);
    expect(neighbours(19)).toEqual([3, 7]);
    expect(neighbours(5)).toEqual([12, 20]);
  });

  it('measures distance around the board', () => {
    expect(segmentDistance(20, 20)).toBe(0);
    expect(segmentDistance(20, 1)).toBe(1);
    expect(segmentDistance(20, 3)).toBe(10); // opposite side
  });
});

describe('X01 rules', () => {
  it('finishes only on a double with double out', () => {
    expect(applyDart(32, D(16), 'double')).toEqual({ kind: 'finished' });
    expect(applyDart(50, BULL, 'double')).toEqual({ kind: 'finished' });
    expect(applyDart(16, S(16), 'double')).toEqual({ kind: 'bust' });
  });

  it('busts below zero and on 1 left', () => {
    expect(applyDart(20, T(20), 'double')).toEqual({ kind: 'bust' });
    expect(applyDart(21, S(20), 'double')).toEqual({ kind: 'bust' });
    expect(applyDart(21, S(20), 'straight')).toEqual({ kind: 'continue', remaining: 1 });
  });

  it('allows treble finishes with master out', () => {
    expect(isFinishingSegment(T(20), 'master')).toBe(true);
    expect(isFinishingSegment(S(20), 'master')).toBe(false);
    expect(applyDart(60, T(20), 'master')).toEqual({ kind: 'finished' });
  });
});
