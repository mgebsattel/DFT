/** Phase 34 – the screen stays on while you play, and the camera scorer reconnects by itself. */
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DRILL_CONFIG, DEFAULT_X01_CONFIG, type ScorerMessage } from '@dft/modes';
import { createMemoryRepositories, type SessionRecord } from '@dft/storage';
import { App } from '../src/app/App';
import { CONNECT_TIMEOUT_MS, ScorerProvider, retryDelay, useScorer, type Scorer } from '../src/app/scorer';
import { IDLE_MS, KeepAwake } from '../src/app/KeepAwake';

const SPEC = { sx: 17, sy: 17, bx: 0, by: 0 };

async function go(path: string) {
  await act(async () => {
    window.location.hash = `/${path}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

class FakeSocket {
  static all: FakeSocket[] = [];
  static OPEN = 1;
  static get last() { return FakeSocket.all.at(-1)!; }
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(readonly url: string) {
    if (!url.startsWith('ws')) throw new SyntaxError('Bad address');
    FakeSocket.all.push(this);
  }
  send(t: string) { this.sent.push(t); }
  close() { this.readyState = 3; }
  accept() { this.readyState = 1; this.onopen?.(); }
  drop() { this.readyState = 3; this.onerror?.(); this.onclose?.(); }
  say(m: ScorerMessage) { this.onmessage?.({ data: JSON.stringify(m) }); }
}

let visibility: DocumentVisibilityState = 'visible';
const show = (v: DocumentVisibilityState) => { visibility = v; document.dispatchEvent(new Event('visibilitychange')); };

beforeEach(() => {
  FakeSocket.all = [];
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'visibilityState');
  Reflect.deleteProperty(navigator, 'wakeLock');
});

describe('Phase 34 – the camera reconnects', () => {
  let scorer: Scorer;
  let got: ScorerMessage[];
  function Probe() { scorer = useScorer(); return null; }
  const run = (f: () => void) => act(async () => { f(); });
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    got = [];
    render(<ScorerProvider><Probe /></ScorerProvider>);
    scorer.subscribe((m) => got.push(m));
    await run(() => scorer.connect({ source: 'network', url: 'ws://pi:8765' }, SPEC));
  });

  it('waits a little longer after each failure, up to 15 seconds', () => {
    expect([0, 1, 2, 3, 4, 50].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });

  it('a lost connection comes back, and a dart sent again counts once', async () => {
    await run(() => FakeSocket.last.accept());
    await run(() => FakeSocket.last.say({ type: 'dart', x: 0, y: 103, id: 'a1' }));
    await run(() => FakeSocket.last.drop());
    expect(scorer.status).toBe('reconnecting');
    await wait(1000);
    expect(FakeSocket.all).toHaveLength(2);
    await run(() => FakeSocket.last.accept());
    expect(scorer.status).toBe('connected');
    await run(() => { FakeSocket.last.say({ type: 'dart', x: 0, y: 103, id: 'a1' }); FakeSocket.last.say({ type: 'dart', x: 5, y: 103, id: 'a2' }); });
    expect(got.filter((m) => m.type === 'dart').map((m) => m.id)).toEqual(['a1', 'a2']);
  });

  it('keeps trying a scorer that is still off, one attempt at a time', async () => {
    await run(() => FakeSocket.last.drop());
    await wait(1000);
    await run(() => FakeSocket.last.drop());
    await wait(1999);
    expect(FakeSocket.all).toHaveLength(2);
    await wait(1);
    expect(FakeSocket.all).toHaveLength(3);
    expect(scorer.status).toBe('reconnecting');
  });

  it('gives up on an attempt that never answers and starts another', async () => {
    await wait(CONNECT_TIMEOUT_MS);
    expect(FakeSocket.all[0]!.readyState).toBe(3);
    await wait(1000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('tries at once when the app comes back to the front or the network returns', async () => {
    for (let i = 0; i < 5; i++) { await run(() => FakeSocket.last.drop()); await wait(retryDelay(i)); }
    await run(() => FakeSocket.last.drop());
    const n = FakeSocket.all.length;
    await run(() => show('hidden'));
    expect(FakeSocket.all).toHaveLength(n);
    await run(() => show('visible'));
    expect(FakeSocket.all).toHaveLength(n + 1);
    await run(() => FakeSocket.last.drop());
    await run(() => window.dispatchEvent(new Event('online')));
    expect(FakeSocket.all).toHaveLength(n + 2);
    // A working connection is left alone.
    await run(() => FakeSocket.last.accept());
    await run(() => show('visible'));
    expect(FakeSocket.all).toHaveLength(n + 2);
  });

  it('Disconnect stops the attempts', async () => {
    await run(() => FakeSocket.last.accept());
    await run(() => FakeSocket.last.drop());
    await run(() => scorer.disconnect());
    await wait(60_000);
    await run(() => show('visible'));
    expect(FakeSocket.all).toHaveLength(1);
    expect(scorer.status).toBe('off');
  });

  it('an address the browser refuses is not tried again', async () => {
    await run(() => scorer.connect({ source: 'network', url: 'nonsense' }, SPEC));
    expect(scorer.status).toBe('error');
    await wait(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe('Phase 34 – after a gap in a game', () => {
  it('asks you to check the visit until the darts are pulled out', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const repos = createMemoryRepositories();
    await repos.settings.update({ dartInput: 'camera', scorer: { source: 'network', url: 'ws://pi:8765' } });
    await repos.sessions.save({ id: 'g', modeId: 'x01', config: { ...DEFAULT_X01_CONFIG }, events: [], createdAt: 1, updatedAt: 1, finished: false, summary: null } as SessionRecord);
    render(<App repos={repos} />);
    await go('game/g');
    await waitFor(() => expect(FakeSocket.all).toHaveLength(1));
    await act(async () => FakeSocket.last.accept());
    expect(screen.queryByText(/connection was lost/)).toBeNull();
    await act(async () => FakeSocket.last.drop());
    expect(screen.getByRole('status', { name: 'Scorer' })).toHaveTextContent(/Trying again/);
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2), { timeout: 3000 });
    await act(async () => FakeSocket.last.accept());
    expect(screen.getByText(/connection was lost/)).toBeInTheDocument();
    await act(async () => FakeSocket.last.say({ type: 'dart', x: 0, y: 103, id: 'b1' }));
    expect(await screen.findByText(/dart 2/)).toBeInTheDocument();
    expect(screen.getByText(/connection was lost/)).toBeInTheDocument();
    await act(async () => FakeSocket.last.say({ type: 'takeout' }));
    expect(screen.queryByText(/connection was lost/)).toBeNull();
  });
});

describe('Phase 34 – the screen stays on', () => {
  let held: Set<object>;
  let request: ReturnType<typeof vi.fn>;
  const newLock = () => {
    const l = Object.assign(new EventTarget(), { release: async () => { if (held.delete(l)) l.dispatchEvent(new Event('release')); } });
    held.add(l);
    return l;
  };
  beforeEach(() => {
    held = new Set();
    request = vi.fn(async () => newLock());
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  const tap = () => act(async () => { document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  const mount = async () => { let r!: ReturnType<typeof render>; await act(async () => { r = render(<KeepAwake />); }); return r; };

  async function open(route: string, modeId: string, config: unknown, events: unknown[] = []) {
    const repos = createMemoryRepositories();
    await repos.sessions.save({ id: 'g', modeId, config, events, createdAt: 1, updatedAt: 1, finished: false, summary: null } as SessionRecord);
    render(<App repos={repos} />);
    await go(`${route}/g`);
  }

  it('in a game, and not on other pages', async () => {
    await open('game', 'x01', { ...DEFAULT_X01_CONFIG });
    await waitFor(() => expect(held.size).toBe(1));
    await go('history');
    await waitFor(() => expect(held.size).toBe(0));
  });

  it('also on the feedback between two rounds, but not on the summary', async () => {
    await open('session', 'checkout-drill', { ...DEFAULT_DRILL_CONFIG, source: { kind: 'fixed', score: 40 }, style: 'quiz', rounds: 1 });
    await waitFor(() => expect(held.size).toBe(1));
    await act(async () => { screen.getByRole('button', { name: 'Show me' }).click(); });
    expect(document.querySelector('.play-area')).toBeNull();
    await waitFor(() => expect(held.size).toBe(1));
    await act(async () => { screen.getByRole('button', { name: /Next|summary|Finish|result/i }).click(); });
    await waitFor(() => expect(held.size).toBe(0));
  });

  it('asks again when the app comes back to the front', async () => {
    await mount();
    await act(async () => { show('hidden'); for (const l of [...held]) await (l as { release(): Promise<void> }).release(); });
    expect(held.size).toBe(0);
    await act(async () => show('visible'));
    expect(held.size).toBe(1);
  });

  it('asks again on the next tap when the browser refused', async () => {
    request.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
    await mount();
    expect(held.size).toBe(0);
    await tap();
    expect(held.size).toBe(1);
    await tap();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('gives the lock back when it arrives after you left', async () => {
    let answer!: (l: unknown) => void;
    request.mockReturnValueOnce(new Promise((ok) => { answer = ok; }));
    const { unmount } = await mount();
    unmount();
    await act(async () => answer(newLock()));
    expect(held.size).toBe(0);
  });

  it('lets a forgotten game sleep, and wakes with the next tap', async () => {
    vi.useFakeTimers();
    await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_MS - 1000); });
    await tap();
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_MS - 1000); });
    expect(held.size).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(held.size).toBe(0);
    await tap();
    expect(held.size).toBe(1);
  });

  it('darts from the camera count as activity', async () => {
    vi.useFakeTimers();
    let scorer!: Scorer;
    function Probe() { scorer = useScorer(); return null; }
    await act(async () => { render(<ScorerProvider><Probe /><KeepAwake /></ScorerProvider>); });
    await act(async () => scorer.connect({ source: 'simulated' }, SPEC));
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_MS - 1000); });
    await act(async () => scorer.throwDart('T20'));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(held.size).toBe(1);
  });

  it('does nothing where the browser has no wake lock', async () => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    await mount();
    await tap();
    expect(request).not.toHaveBeenCalled();
  });
});
