/**
 * Leg engine: expected number of visits to finish from any score (2–1001) for a throw model, with the best aim
 * for every dart. A visit that checks out counts as 1; a bust or a visit without a checkout costs the visit and
 * continues from where it left the player (a bust: from the visit's start).
 *
 * Scores only go down, so starts are solved in increasing order. Within a start's own visit the value depends on
 * itself (all three darts can miss, or bust), so each start is solved by a few Newton steps on that one number,
 * carrying the derivative along with the value.
 *
 * A state that can't bust with the darts left never comes back to the visit's start, so its value is the same in every
 * visit: it is worked out once and shared by all higher starts (phase 31). Only the starts themselves and low scores
 * are solved per visit.
 */
import { ALL_TARGETS, isDouble, isTreble, label, scoreOf, type Segment } from '../board/segment';
import type { OutRule } from '../rules/x01-rules';
import type { ThrowModel } from './throw-model';

export const LEG_MAX_SCORE = 1001;
/** The most one dart can score (T20). */
const MAX_DART = 60;

interface AimTable { readonly aim: Segment; readonly aimScore: number; readonly seg: readonly Segment[]; readonly p: Float64Array; readonly score: Int16Array; readonly fin: Uint8Array }

export interface AimVisits { readonly aim: Segment; readonly visits: number }

export interface LegSolver {
  readonly model: ThrowModel;
  readonly outRule: OutRule;
  /** Expected visits to finish from the start of a visit on `score`. */
  visits(score: number): number;
  /** Aims from (remaining, darts left) in a visit that started on `visitStart`, fewest expected visits first. */
  ranked(remaining: number, dartsLeft: number, visitStart?: number): readonly AimVisits[];
  /** Expected visits (counting this one) when following `aims` while they hit and playing best after a miss. */
  followValue(aims: readonly Segment[], remaining: number, dartsLeft?: number, visitStart?: number): number;
}

const solvers = new Map<string, LegSolver>();

export function legSolver(model: ThrowModel, outRule: OutRule = 'double'): LegSolver {
  const key = `${model.id}|${outRule}`;
  const hit = solvers.get(key);
  if (hit) return hit;

  const finishes = (s: Segment) => outRule === 'double' ? isDouble(s) : outRule === 'master' ? isDouble(s) || isTreble(s) : scoreOf(s) > 0;
  const minLeft = outRule === 'straight' ? 1 : 2;
  const tables: AimTable[] = ALL_TARGETS.map((aim) => {
    const out = model.outcomes(aim).filter((o) => o.p > 1e-6);
    const total = out.reduce((s, o) => s + o.p, 0);
    return {
      aim,
      aimScore: scoreOf(aim),
      seg: out.map((o) => o.segment),
      p: Float64Array.from(out.map((o) => o.p / total)),
      score: Int16Array.from(out.map((o) => scoreOf(o.segment))),
      fin: Uint8Array.from(out.map((o) => (finishes(o.segment) ? 1 : 0))),
    };
  });

  const V = new Float64Array(LEG_MAX_SCORE + 1).fill(NaN);
  let solvedUpTo = minLeft - 1;

  // Scratch arrays for one visit's states, indexed r·4 + d; `stamp` marks which entries belong to the current solve.
  const size = (LEG_MAX_SCORE + 1) * 4;
  const memoV = new Float64Array(size);
  const memoD = new Float64Array(size);
  const stamp = new Uint32Array(size);
  let gen = 0;
  // Values of states that don't depend on the visit's start (NaN = not worked out yet).
  const sharedV = new Float64Array(size).fill(NaN);
  const isShared = (r: number, d: number, start: number) => r < start && r - MAX_DART * d >= minLeft;

  /** Value and d(value)/dx of (r, d) within a visit from `start`, where x = V(start) (unknown while solving it). */
  function solveVisit(start: number, x: number) {
    gen++;
    const g = gen;
    let outD = 0;
    const valueAt = (r: number, d: number): number => {
      if (d === 0) {
        if (r === start) { outD = 1; return 1 + x; }
        outD = 0;
        return 1 + V[r]!;
      }
      const k = r * 4 + d;
      if (stamp[k] === g) { outD = memoD[k]!; return memoV[k]!; }
      const shared = isShared(r, d, start);
      if (shared && !Number.isNaN(sharedV[k]!)) { outD = 0; return sharedV[k]!; }
      let best = Infinity, bestD = 0, bestScore = -1;
      for (let i = 0; i < tables.length; i++) {
        const t = tables[i]!;
        const ps = t.p, sc = t.score, fin = t.fin;
        let v = 0, dv = 0;
        for (let j = 0; j < ps.length; j++) {
          const p = ps[j]!;
          const next = r - sc[j]!;
          if (next === 0 && fin[j]) { v += p; continue; }
          if (next < minLeft) { v += p * (1 + x); dv += p; continue; } // bust: visit lost, back to the start
          const a = valueAt(next, d - 1);
          v += p * a; dv += p * outD;
        }
        const aimScore = t.aimScore;
        if (v < best - 1e-12 || (Math.abs(v - best) <= 1e-12 && aimScore > bestScore)) { best = v; bestD = dv; bestScore = aimScore; }
      }
      stamp[k] = g; memoV[k] = best; memoD[k] = bestD;
      if (shared) sharedV[k] = best;
      outD = bestD;
      return best;
    };
    const v = valueAt(start, 3);
    const g0 = g;
    return { v, dv: outD, has: (r: number, d: number) => stamp[r * 4 + d] === g0 && gen === g0, value: (r: number, d: number) => memoV[r * 4 + d]! };
  }

  function solveUpTo(n: number) {
    for (let s = solvedUpTo + 1; s <= n; s++) {
      if (s < minLeft) { V[s] = 0; continue; }
      let x = s > 2 && Number.isFinite(V[s - 1]!) ? V[s - 1]! + 0.1 : 2;
      for (let it = 0; it < 30; it++) {
        const { v, dv } = solveVisit(s, x);
        // v = a + dv·x under the current aims → fixed point x = a / (1 − dv).
        const next = dv < 1 ? (v - dv * x) / (1 - dv) : v;
        if (Math.abs(next - x) < 1e-10) { x = next; break; }
        x = next;
      }
      V[s] = x;
    }
    solvedUpTo = Math.max(solvedUpTo, n);
  }

  const check = (s: number) => {
    if (!Number.isInteger(s) || s < minLeft || s > LEG_MAX_SCORE) throw new RangeError(`Score must be ${minLeft}–${LEG_MAX_SCORE}: ${s}`);
  };

  /**
   * Values of every state within a visit from `start` (r·4 + d; NaN = not reachable from the start), copied out
   * of the scratch arrays so later solves can't overwrite them. Kept for the last 64 starts.
   */
  const visitTables = new Map<number, Float64Array>();
  function visitTable(start: number): Float64Array {
    let t = visitTables.get(start);
    if (t) { visitTables.delete(start); visitTables.set(start, t); return t; }
    solveUpTo(start);
    solveVisit(start, V[start]!);
    const n = (start + 1) * 4;
    t = new Float64Array(n);
    for (let k = 0; k < n; k++) t[k] = stamp[k] === gen ? memoV[k]! : isShared(k >> 2, k & 3, start) ? sharedV[k]! : NaN;
    visitTables.set(start, t);
    if (visitTables.size > 64) visitTables.delete(visitTables.keys().next().value!);
    return t;
  }

  /** Expected visits from (r, d) in a visit that started on `start`, playing the best aims. */
  function stateValue(r: number, d: number, start: number): number {
    if (d === 0) return r === start ? 1 + V[start]! : 1 + V[r]!;
    const t = visitTable(start);
    let v = t[r * 4 + d]!;
    if (Number.isNaN(v)) { v = rankState(r, d, start)[0]!.visits; t[r * 4 + d] = v; }
    return v;
  }

  /** Aims ranked for a state, values with V(visitStart) known. */
  function rankState(r: number, d: number, start: number): AimVisits[] {
    visitTable(start);
    const x = V[start]!;
    return tables
      .map((t) => {
        let v = 0;
        for (let j = 0; j < t.p.length; j++) {
          const next = r - t.score[j]!;
          if (next === 0 && t.fin[j]) v += t.p[j]!;
          else if (next < minLeft) v += t.p[j]! * (1 + x);
          else v += t.p[j]! * stateValue(next, d - 1, start);
        }
        return { aim: t.aim, visits: v };
      })
      .sort((a, b) => a.visits - b.visits || scoreOf(b.aim) - scoreOf(a.aim));
  }

  const rankCache = new Map<string, readonly AimVisits[]>();
  const solver: LegSolver = {
    model,
    outRule,
    visits(score) {
      check(score);
      solveUpTo(score);
      return V[score]!;
    },
    ranked(remaining, dartsLeft, visitStart = remaining) {
      check(remaining);
      check(visitStart);
      const k = `${remaining}|${dartsLeft}|${visitStart}`;
      let r = rankCache.get(k);
      if (!r) {
        r = Object.freeze(rankState(remaining, dartsLeft, visitStart));
        if (rankCache.size > 4000) rankCache.clear();
        rankCache.set(k, r);
      }
      return r;
    },
    followValue(aims, remaining, dartsLeft = 3, visitStart = remaining) {
      solveUpTo(Math.max(remaining, visitStart));
      const x = V[visitStart]!;
      const follow = (r: number, d: number, i: number): number => {
        if (d === 0) return r === visitStart ? 1 + x : 1 + V[r]!;
        if (i >= aims.length) return solver.ranked(r, d, visitStart)[0]!.visits;
        const t = tables[ALL_TARGETS.indexOf(aims[i]!)]!;
        let v = 0;
        for (let j = 0; j < t.p.length; j++) {
          const next = r - t.score[j]!;
          if (next === 0 && t.fin[j]) v += t.p[j]!;
          else if (next < minLeft) v += t.p[j]! * (1 + x);
          else if (t.seg[j] === t.aim) v += t.p[j]! * follow(next, d - 1, i + 1);
          else v += t.p[j]! * (d - 1 === 0 ? (next === visitStart ? 1 + x : 1 + V[next]!) : solver.ranked(next, d - 1, visitStart)[0]!.visits);
        }
        return v;
      };
      return follow(remaining, dartsLeft, 0);
    },
  };
  if (solvers.size > 8) solvers.clear();
  solvers.set(key, solver);
  return solver;
}

export interface LegAdvice {
  readonly start: number;
  readonly dartsLeft: number;
  /** The best aims while every dart hits (shorter if it checks out). */
  readonly aims: readonly Segment[];
  /** Left after those darts (0 = checked out). */
  readonly leave: number;
  readonly expectedVisits: number;
  /** True when the best play is to bust on purpose (the score goes back to the visit's start). */
  readonly busts?: boolean;
  readonly reasons: readonly string[];
}

const finishesOn = (s: Segment, rule: OutRule) => rule === 'double' ? isDouble(s) : rule === 'master' ? isDouble(s) || isTreble(s) : true;

const fmt = (v: number) => v.toFixed(v < 10 ? 2 : 1);

/** Multi-visit advice: what to aim at now to finish the leg in the fewest visits on average. */
export function adviseLeg(remaining: number, dartsLeft = 3, o: { throwModel?: ThrowModel; outRule?: OutRule } = {}, visitStart = remaining): LegAdvice {
  if (!o.throwModel) throw new Error('adviseLeg needs a throw model');
  const solver = legSolver(o.throwModel, o.outRule ?? 'double');
  const aims: Segment[] = [];
  const minLeft = (o.outRule ?? 'double') === 'straight' ? 1 : 2;
  let r = remaining;
  let busts = false;
  let first: readonly AimVisits[] = [];
  for (let d = dartsLeft; d > 0; d--) {
    const ranked = solver.ranked(r, d, visitStart);
    if (d === dartsLeft) first = ranked;
    const aim = ranked[0]!.aim;
    aims.push(aim);
    const next = r - scoreOf(aim);
    if (next === 0 && finishesOn(aim, o.outRule ?? 'double')) { r = 0; break; }
    if (next < minLeft) { busts = true; r = visitStart; break; } // a deliberate bust: back to the visit's start
    r = next;
  }
  const expectedVisits = first[0]!.visits;
  const reasons = [
    `From ${remaining} this takes ${fmt(expectedVisits)} visits on average at this level${dartsLeft < 3 ? ' (counting this one)' : ''}.`,
    r === 0 ? `${aims.map(label).join(' ')} checks out.`
      : busts ? `${aims.map(label).join(' ')} busts on purpose: back to ${r}, a better finish than what is left now (${fmt(solver.visits(r))} more visits on average).`
      : `${aims.map(label).join(' ')} leaves ${r} (${fmt(solver.visits(r))} more visits on average).`,
  ];
  const alt = first.find((a) => scoreOf(a.aim) !== scoreOf(first[0]!.aim));
  if (alt) reasons.push(fmt(alt.visits) === fmt(expectedVisits) ? `${label(alt.aim)} first is about as good.` : `${label(alt.aim)} first instead: ${fmt(alt.visits)} visits.`);
  return { start: remaining, dartsLeft, aims, leave: r, expectedVisits, ...(busts ? { busts } : {}), reasons };
}
