/**
 * The X01 leg timeline (phase 30): the score each player has left after every visit of a leg, against the darts they
 * have thrown, so you can see who led, where the leg turned and how the finish went.
 */
import { dartsIn, type Visit, type X01State } from './x01';

export interface TimelineStep {
  /** The player's nth visit in this leg (1-based), which is also the round. */
  readonly visit: number;
  /** Darts the player has thrown in this leg after this visit. */
  readonly darts: number;
  /** Score left after this visit (a bust leaves the score the visit started on). */
  readonly remaining: number;
  /** Points that counted (0 for a bust). */
  readonly scored: number;
  readonly result: Exclude<Visit['result'], 'open'>;
  /** The darts, when entered one at a time (empty for a visit entered as its total). */
  readonly hits: readonly string[];
}

export interface TimelineLine {
  readonly player: number;
  readonly name: string;
  /** Finished visits in order; the line starts at the leg's start score with 0 darts. */
  readonly steps: readonly TimelineStep[];
}

export interface TimelineRound {
  /** Each player's score after this round (their last score if they didn't throw it, e.g. after a checkout). */
  readonly remaining: readonly number[];
  /** The player with the lowest score, null when level (or one player). */
  readonly leader: number | null;
}

export interface LegTimeline {
  /** 0-based leg of the match. */
  readonly leg: number;
  readonly start: number;
  /** Who threw first in this leg. */
  readonly starter: number;
  /** Who checked out, null while the leg is open. */
  readonly winner: number | null;
  readonly lines: readonly TimelineLine[];
  readonly rounds: readonly TimelineRound[];
  /** Rounds each player led after. */
  readonly ahead: readonly number[];
  /** Times the lead passed from one player to another (a level round doesn't count as a change). */
  readonly leadChanges: number;
}

/** Every leg of the match that has a finished visit, in order. */
export function legTimelines(state: X01State): LegTimeline[] {
  const cfg = state.config;
  const n = state.players.length;
  const byLeg = new Map<number, Visit[]>();
  for (const v of state.visits) {
    const list = byLeg.get(v.leg);
    if (list) list.push(v);
    else byLeg.set(v.leg, [v]);
  }
  const out: LegTimeline[] = [];
  for (const [leg, visits] of [...byLeg].sort((a, b) => a[0] - b[0])) {
    const lines = state.players.map((p, player): TimelineLine => {
      let darts = 0;
      const steps = visits.filter((v) => v.player === player).map((v, i): TimelineStep => {
        darts += dartsIn(v);
        return {
          visit: i + 1, darts, remaining: v.start - v.scored, scored: v.scored,
          result: v.result === 'open' ? 'done' : v.result, hits: v.darts,
        };
      });
      return { player, name: p.name, steps };
    });
    const count = Math.max(...lines.map((l) => l.steps.length));
    const rounds: TimelineRound[] = [];
    const ahead = Array.from({ length: n }, () => 0);
    let leadChanges = 0, lastLeader: number | null = null;
    for (let r = 0; r < count; r++) {
      const remaining = lines.map((l) => l.steps[Math.min(r, l.steps.length - 1)]?.remaining ?? cfg.startScore);
      const low = Math.min(...remaining);
      const leaders = remaining.flatMap((x, i) => (x === low ? [i] : []));
      const leader = n > 1 && leaders.length === 1 ? leaders[0]! : null;
      if (leader !== null) {
        ahead[leader]!++;
        if (lastLeader !== null && lastLeader !== leader) leadChanges++;
        lastLeader = leader;
      }
      rounds.push({ remaining, leader });
    }
    const last = visits.at(-1)!;
    out.push({
      leg, start: cfg.startScore, starter: visits[0]!.player,
      winner: last.result === 'checkout' ? last.player : null,
      lines, rounds, ahead, leadChanges,
    });
  }
  return out;
}
