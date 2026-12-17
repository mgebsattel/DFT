/** Goals, streaks and bests in the app (phase 13): this profile's sessions, local days, goals from settings. */
import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_GOALS, goalProgress, streak, trainingDays, type Goal, type GoalProgress, type Streak } from '@dft/modes';
import type { SessionRecord } from '@dft/storage';
import { useRepos } from './repos';
import { useSettings } from './profile';
import { modelOf, today } from './plan';

/** Local date of a timestamp, YYYY-MM-DD. */
export const dayOf = (ts: number) => today(new Date(ts));

/** This profile's sessions; null while loading. */
export function useSessions(): SessionRecord[] | null {
  const { sessions } = useRepos();
  const [rows, setRows] = useState<SessionRecord[] | null>(null);
  useEffect(() => { void sessions.list().then(setRows); }, [sessions]);
  return rows;
}

const KINDS = new Set(['days', 'scoring', 'doubles']);

/** Your goals: from settings, the default ones until you change them. */
export function useGoals(): [readonly Goal[] | null, (g: readonly Goal[]) => Promise<void>] {
  const [settings, save] = useSettings();
  const goals = settings ? ((settings.goals?.filter((g) => KINDS.has(g.kind)) as Goal[] | undefined) ?? DEFAULT_GOALS) : null;
  return [goals, async (g) => { if (settings) await save({ ...settings, goals: g }); }];
}

/** `edited`: goals being edited on this screen (the settings hook keeps its own copy). */
export function useWeek(edited?: readonly Goal[]): { streak: Streak; goals: GoalProgress[] } | null {
  const rows = useSessions();
  const [stored] = useGoals();
  const goals = edited ?? stored;
  const [settings] = useSettings();
  return useMemo(() => {
    if (!rows || !goals || !settings) return null;
    const now = today();
    const model = modelOf(settings);
    return { streak: streak(trainingDays(rows, dayOf), now), goals: goals.map((g) => goalProgress(g, rows, { today: now, dayOf, model })) };
  }, [rows, goals, settings]);
}
