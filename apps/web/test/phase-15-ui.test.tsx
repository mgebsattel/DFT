/** Phase 15 – your measured doubles in the app: kept up to date, shown on Strategy, used for routes, switchable. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { scoring } from '@dft/modes';
import { createMemoryRepositories, newSessionId, type Repositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';
import { refreshDoubleRatios } from '../src/app/autoCalibrate';

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function seed(repos: Repositories, d: string, n: number, hits: number) {
  const now = Date.now();
  const events = Array.from({ length: n }, (_, i) => ({ type: 'dart', hit: i < hits ? d : `S${d.slice(1)}`, aim: d }));
  await repos.sessions.save({ id: newSessionId(), modeId: scoring.id, config: { aim: d, rounds: null }, events, createdAt: now, updatedAt: now, finished: true, summary: null } as SessionRecord);
}

describe('Phase 15 – your doubles in the app', () => {
  it('measures your doubles, shows them on Strategy, uses them in Explore, and can be switched off', async () => {
    const repos = createMemoryRepositories();
    await seed(repos, 'D16', 60, 24);
    await seed(repos, 'D20', 60, 2);
    expect(await refreshDoubleRatios(repos)).toBe(true);
    const ratios = (await repos.settings.load()).doubleRatios!;
    expect(ratios[16]).toBeGreaterThan(1);
    expect(ratios[20]).toBeLessThan(1);
    expect(await refreshDoubleRatios(repos)).toBe(false); // nothing moved

    const user = userEvent.setup();
    render(<App repos={repos} />);
    await go('strategy');
    const section = await screen.findByRole('region', { name: 'Your doubles in routes' });
    expect(section).toHaveTextContent(/D16/);
    expect(section).toHaveTextContent(/D20/);

    await go('explore/56');
    expect(await screen.findByLabelText('Recommended route')).toHaveTextContent(/T8\s*D16/);

    await go('strategy');
    await user.click(within(await screen.findByRole('region', { name: 'Your doubles in routes' })).getByRole('checkbox', { name: /Use my measured doubles/ }));
    expect((await repos.settings.load()).useMyDoubles).toBe(false);
    await go('explore/56');
    expect(await screen.findByLabelText('Recommended route')).toHaveTextContent(/S16\s*D20/);
  });

  it('measuring stays on your plain scatter: the doubles page still calls a weak double worse', async () => {
    const repos = createMemoryRepositories();
    await seed(repos, 'D20', 60, 2);
    await refreshDoubleRatios(repos);
    await refreshDoubleRatios(repos); // twice: the ratio must not drift back to 1
    expect((await repos.settings.load()).doubleRatios![20]).toBeLessThan(1);
    render(<App repos={repos} />);
    await go('doubles');
    const row = await screen.findByRole('row', { name: /D20/ });
    expect(row).toHaveTextContent(/worse/);
  });
});
