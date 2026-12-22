import type { Repositories } from '@dft/storage';
import { Home } from '../features/home/Home';
import { TrainerSetup } from '../features/checkout-trainer/TrainerSetup';
import { DrillScreen } from '../features/checkout-trainer/DrillScreen';
import { Explore } from '../features/explore/Explore';
import { History } from '../features/history/History';
import { Stats } from '../features/stats/Stats';
import { Strategy } from '../features/strategy/Strategy';
import { SetupScreen, SetupTrainerSetup } from '../features/setup-trainer/SetupTrainer';
import { GameSetup } from '../features/games/Games';
import { Play } from '../features/home/Play';
import { GameRoute } from '../features/games/GameRoute';
import { useRepos } from './repos';
import { ProfilesProvider } from './profiles';
import { Profiles, ProfileSwitcher } from '../features/profiles/Profiles';
import { Insights } from '../features/insights/Insights';
import { Doubles } from '../features/doubles/Doubles';
import { Goals } from '../features/goals/Goals';
import { FinishMap } from '../features/finishes/FinishMap';
import { Trends } from '../features/trends/Trends';
import { Compare } from '../features/compare/Compare';
import { YourBoard } from '../features/board/YourBoard';
import { Visits } from '../features/visits/Visits';
import { Curve } from '../features/curve/Curve';
import { Legs } from '../features/legs/Legs';
import { Camera } from '../features/camera/Camera';
import { ScorerProvider } from './scorer';
import { ErrorBoundary } from './ErrorBoundary';
import { SaveNotice, SaveStatusProvider } from './saveStatus';
import { AimMap } from '../features/aim/AimMap';
import { navigate, useRoute } from './router';
import { useAutoCalibration } from './autoCalibrate';
import { useEffect } from 'react';
import { insightSessions, warmInsights } from '../features/insights/run';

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

export function App({ repos }: { repos: Repositories }) {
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
            <a href="#/stats" className={page === 'stats' || page === 'insights' || page === 'finishes' || page === 'trends' || page === 'compare' || page === 'board' || page === 'visits' || page === 'curve' || page === 'aim' || page === 'legs' ? 'active' : ''}>Stats</a>
            <a href="#/history" className={page === 'history' ? 'active' : ''}>History</a>
            <a href="#/strategy" className={page === 'strategy' ? 'active' : ''} aria-label="Strategy" title="Your strategy">⚙</a>
          </nav>
          <ProfileSwitcher />
        </header>
        <main>
          <SaveNotice />
          <ErrorBoundary key={`${page ?? ''}/${arg ?? ''}`}>{content}</ErrorBoundary>
        </main>
      </div>
      )}
    </ProfilesProvider>
    </SaveStatusProvider>
    </ScorerProvider>
  );
}
