/**
 * The camera scorer connection (phase 29), shared by every screen: the simulated scorer, or a WebSocket to a real
 * scorer on your network. Screens subscribe to its messages; `DartInput` in camera mode turns them into darts.
 * A lost network connection is opened again until you disconnect (phase 34).
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ThrowSpec } from '@dft/core';
import { createSimulatedScorer, parseScorerMessage, type ScorerMessage, type SimulatedScorer } from '@dft/modes';

export type ScorerSource = { readonly source: 'simulated' | 'network'; readonly url?: string };
export type ScorerStatus = 'off' | 'connecting' | 'connected' | 'reconnecting' | 'error';

/** An attempt without an answer (scorer switched off, wrong address) is dropped after this. */
export const CONNECT_TIMEOUT_MS = 10_000;

/** Pause before trying again after `failures` failed attempts in a row. */
export function retryDelay(failures: number): number {
  return Math.min(15_000, 1000 * 2 ** failures);
}

export interface ScorerState {
  readonly status: ScorerStatus;
  readonly source: ScorerSource | null;
  /** The scorer's own name from its hello. */
  readonly name: string | null;
  readonly error: string | null;
}

export interface Scorer extends ScorerState {
  connect(source: ScorerSource, spec: ThrowSpec): void;
  disconnect(): void;
  /** Called with every message; returns the unsubscribe. */
  subscribe(listener: (m: ScorerMessage) => void): () => void;
  /** Tells the scorer where you aim next (a real scorer may ignore it; the simulators throw there). */
  sendAim(target: string): void;
  /** Simulated scorer only (and the network simulator): throw one dart / pull the darts out now. */
  throwDart(aim: string): void;
  takeout(): void;
}

const OFF: ScorerState = { status: 'off', source: null, name: null, error: null };
const noop = () => {};
const ScorerContext = createContext<Scorer>({ ...OFF, connect: noop, disconnect: noop, subscribe: () => noop, sendAim: noop, throwDart: noop, takeout: noop });

export function useScorer(): Scorer {
  return useContext(ScorerContext);
}

export function ScorerProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ScorerState>(OFF);
  const listeners = useRef(new Set<(m: ScorerMessage) => void>());
  const socket = useRef<WebSocket | null>(null);
  const sim = useRef<SimulatedScorer | null>(null);
  const seen = useRef(new Set<string>());
  /** The network scorer to stay connected to; null when off, simulated or refused. */
  const wanted = useRef<ScorerSource | null>(null);
  const failures = useRef(0);
  /** The next attempt, or the limit on the current one. */
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const { scorer, retryNow } = useMemo(() => {
    const emit = (m: ScorerMessage) => {
      if (m.type === 'dart' && m.id) {
        if (seen.current.has(m.id)) return; // a scorer resending a dart
        seen.current.add(m.id);
      }
      for (const l of [...listeners.current]) l(m);
    };
    const close = () => {
      clearTimeout(timer.current);
      const ws = socket.current;
      socket.current = null;
      sim.current = null;
      if (ws) { ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null; ws.close(); }
    };
    // `seen` survives, so a scorer may send the last darts again after a gap.
    const open = (source: ScorerSource) => {
      close();
      let ws: WebSocket;
      try { ws = new WebSocket(source.url ?? ''); } catch (e) {
        // The browser refuses the address: trying again wouldn't help.
        wanted.current = null;
        setState({ status: 'error', source, name: null, error: e instanceof Error ? e.message : 'Could not connect' });
        return;
      }
      socket.current = ws;
      const lost = () => {
        close();
        setState((s) => ({ ...s, status: 'reconnecting' }));
        timer.current = setTimeout(() => open(source), retryDelay(failures.current++));
      };
      timer.current = setTimeout(lost, CONNECT_TIMEOUT_MS);
      ws.onopen = () => {
        clearTimeout(timer.current);
        setState((s) => ({ ...s, status: 'connected', name: s.name ?? 'Scorer', error: null }));
      };
      ws.onclose = lost; // also follows every error
      ws.onmessage = (e) => {
        const m = parseScorerMessage(typeof e.data === 'string' ? e.data : '');
        if (!m) return;
        failures.current = 0; // not on open: something that accepts and hangs up at once shouldn't be tried every second
        if (m.type === 'hello') setState((s) => ({ ...s, name: m.name ?? 'Scorer' }));
        if (m.type === 'error') setState((s) => ({ ...s, error: m.message }));
        emit(m);
      };
    };
    const retryNow = () => {
      if (!wanted.current || socket.current?.readyState === WebSocket.OPEN) return;
      failures.current = 0;
      open(wanted.current);
    };
    const scorer: Scorer = {
      ...OFF,
      connect(source, spec) {
        close();
        wanted.current = null;
        failures.current = 0;
        seen.current.clear();
        if (source.source === 'simulated') {
          sim.current = createSimulatedScorer({ spec });
          setState({ status: 'connected', source, name: 'Simulated scorer', error: null });
          return;
        }
        wanted.current = source;
        setState({ status: 'connecting', source, name: null, error: null });
        open(source);
      },
      disconnect() { wanted.current = null; close(); setState(OFF); },
      subscribe(l) { listeners.current.add(l); return () => { listeners.current.delete(l); }; },
      sendAim(target) {
        const ws = socket.current;
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'aim', target }));
      },
      throwDart(aim) {
        if (sim.current) { emit(sim.current.throwAt(aim)); return; }
        const ws = socket.current;
        if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ type: 'aim', target: aim })); ws.send(JSON.stringify({ type: 'throw' })); }
      },
      takeout() {
        if (sim.current) { emit(sim.current.takeout()); return; }
        const ws = socket.current;
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'takeout' }));
      },
    };
    return { scorer, retryNow };
  }, []);

  useEffect(() => () => scorer.disconnect(), [scorer]);
  // Back in front (a tablet that slept closes its connections) or back on the network: don't wait for the next attempt.
  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') retryNow(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', retryNow);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', retryNow);
    };
  }, [retryNow]);
  const value = useMemo(() => ({ ...scorer, ...state }), [scorer, state]);
  return <ScorerContext.Provider value={value}>{children}</ScorerContext.Provider>;
}

/** "Connected · Simulated scorer", "Connecting…", "Not connected". */
export function scorerStatusText(s: ScorerState): string {
  switch (s.status) {
    case 'connected': return `Connected · ${s.name ?? 'Scorer'}`;
    case 'connecting': return `Connecting to ${s.source?.url ?? 'the scorer'}…`;
    case 'reconnecting': return `No connection to ${s.source?.url ?? 'the scorer'}. Trying again…`;
    case 'error': return `Not connected: ${s.error ?? 'error'}`;
    default: return 'Not connected';
  }
}
