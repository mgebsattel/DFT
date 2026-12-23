import { ModeGrid } from '../../components/ModeGrid';
import { navigate } from '../../app/router';
import { BackupReminder } from '../../components/Backup';
import { TrainingPlanCard } from '../../components/TrainingPlan';
import { Unfinished } from '../../components/Unfinished';
import { YourWeek } from '../../components/YourWeek';

export function Home() {
  return (
    <div className="page home">
      <BackupReminder />
      <div className="split">
      <div>
      <section className="hero">
        <h1>Finish more legs.</h1>
        <p className="muted">Drill checkouts, learn the best route for every score, and see <em>why</em> it beats the alternatives.</p>
        <div className="row">
          <button className="primary" onClick={() => navigate('play')}>Start training</button>
          <button onClick={() => navigate('explore')}>Look up a finish</button>
        </div>
      </section>

      <Unfinished max={1} />
      <YourWeek />
      </div>
      <div><TrainingPlanCard /></div>
      </div>

      <h2>Modes</h2>
      <ModeGrid />
    </div>
  );
}
