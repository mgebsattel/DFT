/** Phase 13 – streaks, weekly goals and personal bests, all derived from your sessions. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOALS, aroundTheClock, bobs27, goalProgress, newBests, oneTwentyOne, personalBests, scoring, streak, trainingDays, weekStart,
  type DatedSession,
} from '@dft/modes';

/** Days as UTC noon, so day keys don't depend on the machine's time zone. */
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
let n = 0;
const session = (day: string, s: Omit<DatedSession, 'id' | 'createdAt'>): DatedSession => ({ id: `s${++n}`, createdAt: at(day), updatedAt: at(day), ...s });
const dart = (hit: string, aim?: string) => ({ type: 'dart', hit, ...(aim ? { aim } : {}) });
/** A finished scoring session of `visits` visits, each `perVisit` points (as three darts). */
function scoringSession(day: string, visits: number, perVisit: 60 | 100 | 140 | 180): DatedSession {
  const v = { 60: ['S20', 'S20', 'S20'], 100: ['T20', 'S20', 'S20'], 140: ['T20', 'T20', 'S20'], 180: ['T20', 'T20', 'T20'] }[perVisit];
  return session(day, { modeId: scoring.id, config: { aim: 'T20', rounds: visits }, events: Array.from({ length: visits }, () => v.map((h) => dart(h, 'T20'))).flat(), finished: true });
}

describe('Phase 13 – streaks', () => {
  it('a training day is a day with a session you actually played', () => {
    const days = trainingDays([
      scoringSession('2026-12-14', 1, 60),
      session('2026-12-15', { modeId: scoring.id, config: { aim: 'T20', rounds: 10 }, events: [] }), // opened, never played
      session('2026-12-16', { modeId: scoring.id, config: { aim: 'T20', rounds: 10 }, events: [{ type: 'undo' }] }),
    ], dayOf);
    expect([...days]).toEqual(['2026-12-14']);
  });

  it('counts days in a row; a streak still stands in the morning before you have trained', () => {
    const days = new Set(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14', '2026-12-15', '2026-12-16']);
    expect(streak(days, '2026-12-16')).toEqual({ current: 3, longest: 3, trainedToday: true });
    expect(streak(days, '2026-12-17')).toEqual({ current: 3, longest: 3, trainedToday: false }); // train today to keep it
    expect(streak(days, '2026-12-18')).toEqual({ current: 0, longest: 3, trainedToday: false }); // a day missed
    expect(streak(new Set(), '2026-12-18')).toEqual({ current: 0, longest: 0, trainedToday: false });
  });

  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-17')).toBe('2026-12-14'); // Thursday → Monday
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14'); // Sunday
    expect(weekStart('2027-01-01')).toBe('2026-12-28');
  });
});

describe('Phase 13 – weekly goals', () => {
  const ctx = { today: '2026-12-17', dayOf };

  it('train on N days this week (the default goal)', () => {
    expect(DEFAULT_GOALS).toEqual([{ kind: 'days', target: 4 }]);
    const sessions = ['2026-12-11', '2026-12-14', '2026-12-16', '2026-12-16'].map((d) => scoringSession(d, 1, 60)); // last week's doesn't count
    const p = goalProgress({ kind: 'days', target: 4 }, sessions, ctx);
    expect(p).toMatchObject({ value: 2, target: 4, done: false });
    expect(p.fraction).toBeCloseTo(0.5);
    expect(p.label).toMatch(/4 days/);
  });

  it('scoring average this week, from sessions with 3+ full visits', () => {
    const goal = { kind: 'scoring', target: 100 } as const;
    expect(goalProgress(goal, [scoringSession('2026-12-15', 2, 180)], ctx).value).toBeNull(); // too few visits to count
    const p = goalProgress(goal, [scoringSession('2026-12-15', 5, 100), scoringSession('2026-12-16', 5, 140), scoringSession('2026-12-08', 5, 180)], ctx);
    expect(p.value).toBeCloseTo(120); // this week's darts only
    expect(p.done).toBe(true);
  });

  it('doubles hit rate this week, once there are 30 darts at doubles', () => {
    const goal = { kind: 'doubles', target: 0.2 } as const;
    const ladder = (day: string, hits: number, n: number) => session(day, {
      modeId: oneTwentyOne.id, config: oneTwentyOne.defaultConfig, finished: true,
      events: Array.from({ length: n }, (_, i) => dart(i < hits ? 'D16' : 'S16', 'D16')),
    });
    expect(goalProgress(goal, [ladder('2026-12-15', 5, 20)], ctx).value).toBeNull();
    const p = goalProgress(goal, [ladder('2026-12-15', 5, 20), ladder('2026-12-16', 2, 20)], ctx);
    expect(p.value).toBeCloseTo(7 / 40);
    expect(p.done).toBe(false);
  });
});

describe('Phase 13 – personal bests', () => {
  it('one best per comparable kind: scoring needs 10 visits, Around the Clock compares like with like', () => {
    const atc = (day: string, ring: 'any' | 'double', darts: number) => session(day, {
      modeId: aroundTheClock.id, config: { ring, includeBull: false }, finished: true,
      events: Array.from({ length: 20 }, (_, i) => [...Array.from({ length: darts / 20 - 1 }, () => dart('Miss')), dart(ring === 'double' ? `D${i + 1}` : `S${i + 1}`)]).flat(),
    });
    const bests = personalBests([
      scoringSession('2026-12-01', 10, 100), scoringSession('2026-12-02', 5, 180), // the short one sets the best visit, not the average
      atc('2026-12-03', 'any', 40), atc('2026-12-04', 'double', 100),
      session('2026-12-05', { modeId: bobs27.id, config: bobs27.defaultConfig, finished: true, events: Array.from({ length: 21 }, () => ({ type: 'round', hits: 1 })) }),
    ]);
    const get = (k: string) => bests.find((b) => b.key === k);
    expect(get('scoring-average')?.value).toBeCloseTo(100);
    expect(get('scoring-visit')?.value).toBe(180);
    expect(get('atc:any')?.value).toBe(40);
    expect(get('atc:double')?.value).toBe(100); // not beaten by the easier 'any' round
    expect(get('bobs-27')?.value).toBe(27 + 2 * 210 + 50);
  });

  it('a new best beats every earlier session of its kind; the very first one is not news', () => {
    const a = scoringSession('2026-12-01', 10, 100);
    const b = scoringSession('2026-12-02', 10, 140);
    const c = scoringSession('2026-12-03', 10, 100);
    expect(newBests([a], a.id)).toEqual([]);
    expect(newBests([a, b, c], b.id).map((x) => x.key)).toEqual(['scoring-average', 'scoring-visit']);
    expect(newBests([a, b, c], c.id)).toEqual([]);
    expect(newBests([a, b, c], b.id)[0]).toMatchObject({ value: 140, previous: 100 });
  });
});
