/**
 * Today's training on this device (phase 11): generated once a day per profile and kept in localStorage, so it
 * doesn't shift while you work through it; each item remembers the session started from it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { gaussianModel, throwModelFor } from '@dft/core';
import {
  aroundTheClock, bobs27, doublesReport, finishStats, oneTwentyOne, trainingPlan,
  type CheckoutDrillConfig, type DoublesReport, type DrillEvent, type PlanItem, type TrainingPlan,
} from '@dft/modes';
import type { SessionRecord, Settings } from '@dft/storage';
import { useRepos } from './repos';
import { navigate } from './router';
import { useProfiles } from './profiles';
import { strategyConfig, useSettings } from './profile';
import { startDrill } from '../features/checkout-trainer/start';
import { startGame } from '../features/games/session';

export const planKey = (profileId: string) => `dft.plan.${profileId}`;

interface StoredPlan extends TrainingPlan {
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

  const generate = useCallback((list: readonly SessionRecord[], s: Settings): StoredPlan => {
    const drills = list.filter((r) => r.modeId === 'checkout-drill').map((r) => ({ config: r.config as CheckoutDrillConfig, events: r.events as DrillEvent[] }));
    const ladderHighs = list
      .filter((r) => r.modeId === oneTwentyOne.id && r.finished && typeof (r.summary as { highest?: unknown } | null)?.highest === 'number')
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => (r.summary as { highest: number }).highest);
    const p = trainingPlan({ doubles: doublesReport(list, modelOf(s)), finishes: finishStats(drills), ladderHighs, date: today(), outRule: s.outRule ?? 'double' });
    return { ...p, started: {} };
  }, []);

  useEffect(() => {
    if (!rows || !settings) return;
    const stored = read(active.id);
    if (stored && stored.date === today()) { setPlan(stored); return; }
    const fresh = generate(rows, settings);
    write(active.id, fresh);
    setPlan(fresh);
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
    else record(await startGame(repos, oneTwentyOne, { ...st.config, ...strategyConfig(settings) }));
  }

  function renew() {
    if (!rows || !settings) return;
    const fresh = generate(rows, settings);
    write(active.id, fresh);
    setPlan(fresh);
  }

  return { plan, stateOf, start, renew };
}
