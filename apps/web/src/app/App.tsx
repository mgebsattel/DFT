import { cacheSessions, type Repositories } from '@dft/storage';
import { Home } from '../features/home/Home';
import { TrainerSetup } from '../features/checkout-trainer/TrainerSetup';
import { DrillScreen } from '../features/checkout-trainer/DrillScreen';
import { Explore } from '../features/explore/Explore';
import { History } from '../features/history/History';
import { SetupScreen, SetupTrainerSetup } from '../features/setup-trainer/SetupTrainer';
import { GameSetup } from '../features/games/Games';
import { Play } from '../features/home/Play';
import { GameRoute } from '../features/games/GameRoute';
import { useRepos } from './repos';
import { ProfilesProvider } from './profiles';
import { Profiles, ProfileSwitcher } from '../features/profiles/Profiles';
import { ScorerProvider } from './scorer';
import { ErrorBoundary } from './ErrorBoundary';
import { lazyPage } from './lazyPage';
import { SaveNotice, SaveStatusProvider } from './saveStatus';
import { navigate, useRoute } from './router';
import { useAutoCalibration } from './autoCalibrate';
import { Suspense, useEffect, useMemo } from 'react';
import { insightSessions, warmInsights } from '../features/insights/run';

// Loaded when first opened (phase 32; precached, so offline too). Everything you play stays in the main file: a game never
// waits for, or fails on, a download. History too, because a broken page sends you there.
const Stats = lazyPage(() => import('../features/stats/Stats').then((m) => m.Stats));
const Strategy = lazyPage(() => import('../features/strategy/Strategy').then((m) => m.Strategy));
const Insights = lazyPage(() => import('../features/insights/Insights').then((m) => m.Insights));
const Doubles = lazyPage(() => import('../features/doubles/Doubles').then((m) => m.Doubles));
const Goals = lazyPage(() => import('../features/goals/Goals').then((m) => m.Goals));
const FinishMap = lazyPage(() => import('../features/finishes/FinishMap').then((m) => m.FinishMap));
const Trends = lazyPage(() => import('../features/trends/Trends').then((m) => m.Trends));
const Compare = lazyPage(() => import('../features/compare/Compare').then((m) => m.Compare));
const YourBoard = lazyPage(() => import('../features/board/YourBoard').then((m) => m.YourBoard));
const Visits = lazyPage(() => import('../features/visits/Visits').then((m) => m.Visits));
const Curve = lazyPage(() => import('../features/curve/Curve').then((m) => m.Curve));
const Achievements = lazyPage(() => import('../features/achievements/Achievements').then((m) => m.Achievements));
const Legs = lazyPage(() => import('../features/legs/Legs').then((m) => m.Legs));
const Camera = lazyPage(() => import('../features/camera/Camera').then((m) => m.Camera));
const AimMap = lazyPage(() => import('../features/aim/AimMap').then((m) => m.AimMap));

function AutoCalibrate({ page }: { page: string }) {
  const repos = useRepos();
  useAutoCalibration(repos, page);
  // Phase 18: warm the Insights worker once per profile, a few seconds after the app opens.
  useEffect(() => warmInsights(async () => {
    const [rows, s] = await Promise.all([repos.sessions.list(), repos.settings.load()]);
    return { sessions: insightSessions(rows), options: { sigma: s.throwSigma, spec: s.throwSpec } };
  }), [repos]);
  return null;
}

export function App({ repos: stored }: { repos: Repositories }) {
  // Sessions are read from the device once; back in front, another tab may have changed them.
  const repos = useMemo(() => cacheSessions(stored), [stored]);
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') repos.refresh(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [repos]);
  const [page, arg] = useRoute();
  let content;
  switch (page) {
    case 'train': content = <TrainerSetup />; break;
    case 'session': content = arg ? <DrillScreen key={arg} id={arg} /> : <TrainerSetup />; break;
    case 'explore': content = <Explore initialScore={arg ? Number(arg) : undefined} />; break;
    case 'history': content = <History />; break;
    case 'setup-train': content = <SetupTrainerSetup />; break;
    case 'setup': content = arg ? <SetupScreen key={arg} id={arg} /> : <SetupTrainerSetup />; break;
    case 'play': content = arg ? <GameSetup key={arg} modeId={arg} /> : <Play />; break;
    case 'game': content = arg ? <GameRoute key={arg} id={arg} /> : <Home />; break;
    case 'stats': content = <Stats />; break;
    case 'strategy': content = <Strategy />; break;
    case 'profiles': content = <Profiles />; break;
    case 'insights': content = <Insights />; break;
    case 'doubles': content = <Doubles />; break;
    case 'goals': content = <Goals />; break;
    case 'finishes': content = <FinishMap />; break;
    case 'trends': content = <Trends />; break;
    case 'compare': content = <Compare />; break;
    case 'board': content = <YourBoard />; break;
    case 'visits': content = <Visits />; break;
    case 'curve': content = <Curve />; break;
    case 'aim': content = <AimMap />; break;
    case 'achievements': content = <Achievements />; break;
    case 'legs': content = <Legs />; break;
    case 'camera': content = <Camera />; break;
    default: content = <Home />;
  }
  return (
    <ScorerProvider>
    <SaveStatusProvider>
    <ProfilesProvider repos={repos}>
      {() => (
      <div className="app">
        <AutoCalibrate page={page} />
        <header className="topbar">
          <button className="brand" onClick={() => navigate('')} aria-label="Home">
            <span className="brand-mark" aria-hidden>◎</span> DFT
          </button>
          <nav>
            <a href="#/play" className={['train', 'session', 'setup-train', 'setup', 'play', 'game'].includes(page) ? 'active' : ''}>Play</a>
            <a href="#/explore" className={page === 'explore' ? 'active' : ''}>Explore</a>
            <a href="#/stats" className={page === 'stats' || page === 'insights' || page === 'finishes' || page === 'trends' || page === 'compare' || page === 'board' || page === 'visits' || page === 'curve' || page === 'aim' || page === 'legs' || page === 'achievements' ? 'active' : ''}>Stats</a>
            <a href="#/history" className={page === 'history' ? 'active' : ''}>History</a>
            <a href="#/strategy" className={page === 'strategy' ? 'active' : ''} aria-label="Strategy" title="Your strategy">⚙</a>
          </nav>
          <ProfileSwitcher />
        </header>
        <main>
          <SaveNotice />
          <ErrorBoundary key={`${page ?? ''}/${arg ?? ''}`}>
            <Suspense fallback={<div className="page"><p className="muted">Loading…</p></div>}>{content}</Suspense>
          </ErrorBoundary>
        </main>
      </div>
      )}
    </ProfilesProvider>
    </SaveStatusProvider>
    </ScorerProvider>
  );
}
