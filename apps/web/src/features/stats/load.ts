import { useEffect, useState } from 'react';
import type { CheckoutDrillConfig, DrillEvent, DrillSessionData } from '@dft/modes';
import { useRepos } from '../../app/repos';

/** All checkout-drill sessions as replayable data; null while loading. */
export function useDrillSessions(): DrillSessionData[] | null {
  const { sessions } = useRepos();
  const [data, setData] = useState<DrillSessionData[] | null>(null);
  useEffect(() => {
    void sessions.list({ modeId: 'checkout-drill' }).then((rows) =>
      setData(rows.map((r) => ({ config: r.config as CheckoutDrillConfig, events: r.events as DrillEvent[] }))),
    );
  }, [sessions]);
  return data;
}
