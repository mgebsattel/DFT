/**
 * What to aim at in Cricket (phase 40): each aim is worth what it does on average, over everywhere your scatter may put
 * the dart. The suggestion and the computer opponent use the same function.
 *
 * A mark that helps you close is worth a little more on a high number while you could still score there. Points count
 * until you lead by `lead`: beyond that, closing wins the game sooner. A dart that wins the game is worth most of all. The weights come from strategies playing each other
 * at pro, club and beginner scatter: these beat "the highest open number first" in about 60% of games. Extra worth for
 * shutting a number an opponent scores on made it lose more, so there is none.
 */
import { BULL, S, T, gaussianModel, label, parseSegment, throwModelFor, type Segment, type ThrowModel } from '@dft/core';
import { dartRandom, sampleSegment } from '../simulate';
import { CRICKET_NUMBERS, cricketMarks, isCricketBotTurn, type CricketConfig, type CricketState } from './cricket';

export const CRICKET_WEIGHTS = { attack: 0.3, points: 1.4, lead: 40, win: 10 };

const AIMS: readonly Segment[] = CRICKET_NUMBERS.flatMap((n) => (n === 25 ? [BULL] : [T(n), S(n)]));

export interface CricketAim {
  /** "T20", "S19", "Bull". */
  readonly aim: string;
  readonly number: number;
  /** close: it still needs marks; score: it is closed, and an opponent isn't. */
  readonly kind: 'close' | 'score';
}

/** What is best to aim at for the player whose turn it is; null once the game is over. */
export function cricketAim(s: CricketState, model: ThrowModel): CricketAim | null {
  if (s.winner !== null) return null;
  const w = CRICKET_WEIGHTS;
  const me = s.players[s.current]!;
  const others = s.players.filter((_, i) => i !== s.current);
  const toGo = CRICKET_NUMBERS.reduce((n, x) => n + Math.max(0, 3 - (me.marks[x] ?? 0)), 0);
  const theirs = others.length ? Math.max(...others.map((p) => p.points)) : 0;
  const room = others.length ? Math.max(0, theirs + w.lead - me.points) : 0;
  const info = new Map(CRICKET_NUMBERS.map((n) => {
    const need = Math.max(0, 3 - (me.marks[n] ?? 0));
    const open = others.some((p) => (p.marks[n] ?? 0) < 3);
    return [n, { need, open, mark: 1 + (open ? w.attack * (n / 20) : 0) }] as const;
  }));
  const worth = (aim: Segment) => model.outcomes(aim).reduce((sum, o) => {
    const { number, marks } = cricketMarks(o.segment);
    if (number === null) return sum;
    const i = info.get(number)!;
    const closing = Math.min(marks, i.need);
    const points = i.open ? Math.min((marks - closing) * number, room) : 0;
    const scored = i.open ? (marks - closing) * number : 0;
    const wins = toGo - closing === 0 && me.points + scored >= theirs;
    return sum + o.p * (closing * i.mark + (points / 20) * w.points + (wins ? w.win : 0));
  }, 0);
  let best: Segment = BULL, most = -1;
  for (const a of AIMS) {
    const v = worth(a);
    if (v > most + 1e-9) { best = a; most = v; }
  }
  const { number } = cricketMarks(best);
  return { aim: label(best), number: number!, kind: info.get(number!)!.need > 0 ? 'close' : 'score' };
}

/** The scatter the suggestion is made for; null in games without hints. */
export const cricketModel = (c: CricketConfig): ThrowModel | null =>
  (c.hints ? throwModelFor({ ...(c.throwSigma !== undefined ? { throwSigma: c.throwSigma } : {}), throwSpec: c.throwSpec ?? null }) ?? null : null);

/** The computer's next dart, or null when it isn't its turn. Fixed by the seed and how many darts it has thrown. */
export function cricketBotDart(s: CricketState): string | null {
  if (!isCricketBotTurn(s)) return null;
  const model = gaussianModel(s.config.bots![s.current]!);
  const aim = cricketAim(s, model)!;
  return label(sampleSegment(model, parseSegment(aim.aim)!, dartRandom(s.config.seed ?? 1, s.current, s.players[s.current]!.darts)));
}
