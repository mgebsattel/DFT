import { MODE_REGISTRY } from '@dft/modes';
import { ModeGrid } from '../../components/ModeGrid';
import { Unfinished } from '../../components/Unfinished';
import { BackupReminder } from '../../components/Backup';

const FINISHING = ['checkout-drill', 'setup-drill', '121', 'finish-duel'];

/** Every way to play: finishing drills first, then games and practice routines. */
export function Play() {
  return (
    <div className="page play">
      <h1>Play</h1>
      <BackupReminder />
      <Unfinished max={3} />
      <section aria-label="Finishing">
        <h2>Finishing</h2>
        <ModeGrid modes={MODE_REGISTRY.filter((m) => FINISHING.includes(m.id))} />
      </section>
      <section aria-label="Games and practice">
        <h2>Games and practice</h2>
        <ModeGrid modes={MODE_REGISTRY.filter((m) => !FINISHING.includes(m.id))} />
      </section>
    </div>
  );
}
