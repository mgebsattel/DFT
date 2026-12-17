/**
 * Decision tree for a visit: aim at the next dart of the plan, and for each likely landing (from the throw model)
 * say what it leaves and what to do next with the darts still in hand. A hit on the plan follows your route; after
 * a miss the best route from there (your strategy), or set-up advice when nothing can be finished this visit.
 */
import { label, type Segment } from '../board/segment';
import { applyDart } from '../rules/x01-rules';
import { canFinish, type Route } from '../solver/enumerate';
import type { ThrowModel } from '../probability/throw-model';
import { bestRoute, type StrategyOptions } from './ranker';
import { adviseSetup } from './setup';

export type TreeState =
  /** Darts in hand: aim at `route[0]` (or the set-up aims when there is no finish). */
  | 'play'
  | 'checkout'
  /** Busted: the score goes back to where the visit started (`remaining`). */
  | 'bust'
  /** No darts left without a checkout: `remaining` is what's left for the next visit. */
  | 'leave';

export interface TreeBranch {
  /** Where the dart landed ("T16", "S8", "Miss", …). */
  readonly hit: string;
  readonly p: number;
  /** The dart hit what the plan aimed at. */
  readonly planned: boolean;
  readonly node: TreeNode;
}

export interface TreeNode {
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly state: TreeState;
  /** The route from here (finishable with the darts left), as labels. */
  readonly route: readonly string[] | null;
  /** No finish from here this visit: what to aim at to leave a good score, and what it leaves. */
  readonly setup: { readonly aims: readonly string[]; readonly leave: number } | null;
  /** Chance of checking out this visit from here, following this plan (and the best route after misses). */
  readonly pFinish: number;
  /** Likely landings of the next dart, most likely first (none for set-ups and end states). */
  readonly branches: readonly TreeBranch[];
  /** Probability of the landings not listed. */
  readonly other: number;
  /** Root only: when the first dart misses the plan, the share of those darts that still leave a finish. */
  readonly missesOnFinish?: number;
}

export interface TreeOptions {
  /** Landings less likely than this are left out of `branches` (still counted in `pFinish`). Default 2%. */
  readonly minP?: number;
  /** At most this many branches per dart. Default 8. */
  readonly maxBranches?: number;
}

const end = (remaining: number, dartsLeft: number, state: TreeState, pFinish: number): TreeNode =>
  ({ remaining, dartsLeft, state, route: null, setup: null, pFinish, branches: [], other: 0 });

export function decisionTree(
  remaining: number, dartsLeft: number, route: Route | null, o: StrategyOptions, model: ThrowModel, t: TreeOptions = {},
): TreeNode {
  const outRule = o.outRule ?? 'double';
  const minP = t.minP ?? 0.02;
  const maxBranches = t.maxBranches ?? 8;
  const visitStart = remaining;
  const bestCache = new Map<string, readonly Segment[] | null>();
  const best = (r: number, d: number) => {
    const k = `${r}|${d}`;
    if (!bestCache.has(k)) bestCache.set(k, canFinish(r, d, outRule) ? bestRoute(r, d, o) : null);
    return bestCache.get(k)!;
  };
  // pFinish of a node that plays the best route: depends only on (remaining, darts), so it is shared.
  const pBestCache = new Map<string, number>();

  /** Chance to check out from (r, d) following `plan` (the best route when null), over every landing. */
  function pFinish(r: number, d: number, plan: readonly Segment[] | null): number {
    if (d <= 0) return 0;
    const key = plan ? null : `${r}|${d}`;
    if (key && pBestCache.has(key)) return pBestCache.get(key)!;
    const route = plan ?? best(r, d);
    let p = 0;
    if (route && route.length) {
      const aim = route[0]!;
      for (const out of model.outcomes(aim)) {
        if (out.p < 1e-5) continue;
        const res = applyDart(r, out.segment, outRule);
        if (res.kind === 'finished') p += out.p;
        else if (res.kind === 'continue') p += out.p * pFinish(res.remaining, d - 1, out.segment === aim && plan ? plan.slice(1) : null);
      }
    }
    if (key) pBestCache.set(key, p);
    return p;
  }

  function node(r: number, d: number, plan: readonly Segment[] | null, root: boolean): TreeNode {
    const route = plan && plan.length ? plan : best(r, d);
    if (!route || !route.length) {
      const a = adviseSetup(r, d, o);
      return { remaining: r, dartsLeft: d, state: 'play', route: null, setup: { aims: a.aims.map(label), leave: a.leave }, pFinish: 0, branches: [], other: 0 };
    }
    const aim = route[0]!;
    const all = model.outcomes(aim).filter((x) => x.p >= 1e-5);
    const shown = all.filter((x) => x.p >= minP).slice(0, maxBranches);
    const branches: TreeBranch[] = shown.map((out) => {
      const planned = out.segment === aim;
      const res = applyDart(r, out.segment, outRule);
      const child: TreeNode =
        res.kind === 'finished' ? end(0, d - 1, 'checkout', 1)
        : res.kind === 'bust' ? end(visitStart, d - 1, 'bust', 0)
        : d - 1 === 0 ? end(res.remaining, 0, 'leave', 0)
        : node(res.remaining, d - 1, planned ? route.slice(1) : null, false);
      return { hit: label(out.segment), p: out.p, planned, node: child };
    });
    let missesOnFinish: number | undefined;
    if (root) {
      let miss = 0, onFinish = 0;
      for (const out of all) {
        if (out.segment === aim) continue;
        miss += out.p;
        const res = applyDart(r, out.segment, outRule);
        if (res.kind === 'finished' || (res.kind === 'continue' && d > 1 && canFinish(res.remaining, d - 1, outRule))) onFinish += out.p;
      }
      missesOnFinish = miss > 0 ? onFinish / miss : 1;
    }
    return {
      remaining: r, dartsLeft: d, state: 'play', route: route.map(label), setup: null,
      pFinish: pFinish(r, d, plan && plan.length ? plan : null),
      branches,
      other: Math.max(0, 1 - branches.reduce((n, b) => n + b.p, 0)),
      ...(missesOnFinish !== undefined ? { missesOnFinish } : {}),
    };
  }

  return node(remaining, dartsLeft, route && route.length ? route : null, true);
}
