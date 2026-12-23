/**
 * Today's training on this device (phase 11): generated once a day per profile and kept in localStorage, so it
 * doesn't shift while you work through it; each item remembers the session started from it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { bestScoringAims, gaussianModel, throwModelFor } from '@dft/core';
import {
  MIN_SCORING_VISITS, aroundTheClock, bobs27, doublesReport, replay, oneTwentyOne, scoring, scoringSummary, trainingPlan,
  type DoublesReport, type PlanItem, type ScoringConfig, type ScoringEvent, type TrainingPlan,
} from '@dft/modes';
import type { SessionRecord, Settings } from '@dft/storage';
import { useRepos } from './repos';
import { navigate } from './router';
import { useProfiles } from './profiles';
import { strategyConfig, useSettings } from './profile';
import { startDrill } from '../features/checkout-trainer/start';
import { startGame } from '../features/games/session';
import { loadBoardFinishes } from '../features/stats/load';

const replayScoring = (config: ScoringConfig, events: readonly ScoringEvent[]) => replay(scoring, config, events);

export const planKey = (profileId: string) => `dft.plan.${profileId}`;

/** Bump when the plan gains or loses items: a plan stored today with an older version is made again. */
const PLAN_VERSION = 4;

interface StoredPlan extends TrainingPlan {
  readonly version?: number;
  /** Item id → the session started from it today. */
  readonly started: Readonly<Record<string, string>>;
}

export type ItemState = 'todo' | 'started' | 'done';

/** Local date, YYYY-MM-DD. */
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

function read(profileId: string): StoredPlan | null {
  try { return JSON.parse(localStorage.getItem(planKey(profileId)) ?? 'null') as StoredPlan | null; } catch { return null; }
}
function write(profileId: string, p: StoredPlan) {
  try { localStorage.setItem(planKey(profileId), JSON.stringify(p)); } catch { /* private mode */ }
}

export function modelOf(s: Settings) {
  return throwModelFor({ throwSigma: s.throwSigma, ...(s.throwSpec ? { throwSpec: s.throwSpec } : {}) }) ?? gaussianModel(s.throwSigma);
}

/** Your doubles from this profile's sessions; null while loading. */
export function useDoubles(): DoublesReport | null {
  const { sessions } = useRepos();
  const [settings] = useSettings();
  const [rows, setRows] = useState<SessionRecord[] | null>(null);
  useEffect(() => { void sessions.list().then(setRows); }, [sessions]);
  return useMemo(() => (rows && settings ? doublesReport(rows, modelOf(settings)) : null), [rows, settings]);
}

export function usePlan() {
  const repos = useRepos();
  const { active } = useProfiles();
  const [settings] = useSettings();
  const [rows, setRows] = useState<SessionRecord[] | null>(null);
  const [plan, setPlan] = useState<StoredPlan | null>(null);
  useEffect(() => { void repos.sessions.list().then(setRows); }, [repos]);

  const generate = useCallback(async (list: readonly SessionRecord[], s: Settings): Promise<StoredPlan> => {
    const ladderHighs = list
      .filter((r) => r.modeId === oneTwentyOne.id && r.finished && typeof (r.summary as { highest?: unknown } | null)?.highest === 'number')
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => (r.summary as { highest: number }).highest);
    // If the analysis can't run, the plan still comes, with the everyday finishes.
    const finishes = await loadBoardFinishes(list, s).catch((e: unknown) => { console.error('Your weakest finishes could not be worked out', e); return {}; });
    const model = modelOf(s);
    const averages = list
      .filter((r) => r.modeId === scoring.id)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => scoringSummary(replayScoring(r.config as ScoringConfig, r.events as ScoringEvent[])))
      .filter((x) => x.rounds >= MIN_SCORING_VISITS && x.average !== null)
      .map((x) => x.average!);
    const p = trainingPlan({
      doubles: doublesReport(list, model), finishes, ladderHighs, date: today(), outRule: s.outRule ?? 'double',
      scoring: { aims: bestScoringAims(model), averages },
    });
    return { ...p, version: PLAN_VERSION, started: {} };
  }, []);

  useEffect(() => {
    if (!rows || !settings) return;
    const stored = read(active.id);
    if (stored && stored.date === today() && stored.version === PLAN_VERSION) { setPlan(stored); return; }
    let live = true;
    void generate(rows, settings).then((made) => {
      if (!live) return;
      let fresh = made;
      // Made again after an update: keep what was already started today.
      if (stored && stored.date === today()) {
        const ids = new Set(fresh.items.map((i) => i.id as string));
        fresh = { ...fresh, started: Object.fromEntries(Object.entries(stored.started).filter(([id]) => ids.has(id))) };
      }
      write(active.id, fresh);
      setPlan(fresh);
    }).catch((e: unknown) => console.error('Making your plan failed', e));
    return () => { live = false; };
  }, [rows, settings, active.id, generate]);

  const stateOf = (item: PlanItem): ItemState => {
    const id = plan?.started[item.id];
    if (!id) return 'todo';
    const s = rows?.find((r) => r.id === id);
    return s?.finished ? 'done' : s ? 'started' : 'todo';
  };

  async function start(item: PlanItem) {
    if (!plan || !settings) return;
    const existing = plan.started[item.id];
    if (existing && stateOf(item) === 'started') {
      // Carry on where you left off.
      navigate(`${item.start.modeId === 'checkout-drill' ? 'session' : 'game'}/${existing}`);
      return;
    }
    const st = item.start;
    // Starting navigates to the new session; the plan then remembers which one belongs to the item.
    const record = (sessionId: string) => write(active.id, { ...plan, started: { ...plan.started, [item.id]: sessionId } });
    if (st.modeId === 'checkout-drill') record(await startDrill(repos, st.config, false));
    else if (st.modeId === 'around-the-clock') record(await startGame(repos, aroundTheClock, st.config));
    else if (st.modeId === 'bobs-27') record(await startGame(repos, bobs27, st.config));
    else if (st.modeId === 'scoring') record(await startGame(repos, scoring, st.config));
    else record(await startGame(repos, oneTwentyOne, { ...st.config, ...strategyConfig(settings) }));
  }

  async function renew() {
    if (!rows || !settings) return;
    const fresh = await generate(rows, settings);
    write(active.id, fresh);
    setPlan(fresh);
  }

  return { plan, stateOf, start, renew };
}
