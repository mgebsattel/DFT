/**
 * The camera scorer connection (phase 29), shared by every screen: the simulated scorer, or a WebSocket to a real
 * scorer on your network. Screens subscribe to its messages; `DartInput` in camera mode turns them into darts.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ThrowSpec } from '@dft/core';
import { createSimulatedScorer, parseScorerMessage, type ScorerMessage, type SimulatedScorer } from '@dft/modes';

export type ScorerSource = { readonly source: 'simulated' | 'network'; readonly url?: string };
export type ScorerStatus = 'off' | 'connecting' | 'connected' | 'error';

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

  const scorer = useMemo<Scorer>(() => {
    const emit = (m: ScorerMessage) => {
      if (m.type === 'dart' && m.id) {
        if (seen.current.has(m.id)) return; // a scorer resending a dart
        seen.current.add(m.id);
      }
      for (const l of [...listeners.current]) l(m);
    };
    const close = () => {
      const ws = socket.current;
      socket.current = null;
      sim.current = null;
      if (ws) { ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null; ws.close(); }
    };
    return {
      ...OFF,
      connect(source, spec) {
        close();
        seen.current.clear();
        if (source.source === 'simulated') {
          sim.current = createSimulatedScorer({ spec });
          setState({ status: 'connected', source, name: 'Simulated scorer', error: null });
          return;
        }
        let ws: WebSocket;
        try { ws = new WebSocket(source.url ?? ''); } catch (e) {
          setState({ status: 'error', source, name: null, error: e instanceof Error ? e.message : 'Could not connect' });
          return;
        }
        socket.current = ws;
        setState({ status: 'connecting', source, name: null, error: null });
        ws.onopen = () => setState((s) => ({ ...s, status: 'connected', name: s.name ?? 'Scorer' }));
        ws.onerror = () => setState((s) => ({ ...s, status: 'error', error: 'No connection to the scorer' }));
        ws.onclose = () => { if (socket.current === ws) { socket.current = null; setState((s) => ({ ...s, status: s.status === 'error' ? 'error' : 'off', error: s.error ?? 'The scorer closed the connection' })); } };
        ws.onmessage = (e) => {
          const m = parseScorerMessage(typeof e.data === 'string' ? e.data : '');
          if (!m) return;
          if (m.type === 'hello') setState((s) => ({ ...s, name: m.name ?? 'Scorer' }));
          if (m.type === 'error') setState((s) => ({ ...s, error: m.message }));
          emit(m);
        };
      },
      disconnect() { close(); setState(OFF); },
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
  }, []);

  useEffect(() => () => scorer.disconnect(), [scorer]);
  const value = useMemo(() => ({ ...scorer, ...state }), [scorer, state]);
  return <ScorerContext.Provider value={value}>{children}</ScorerContext.Provider>;
}

/** "Connected · Simulated scorer", "Connecting…", "Not connected". */
export function scorerStatusText(s: ScorerState): string {
  switch (s.status) {
    case 'connected': return `Connected · ${s.name ?? 'Scorer'}`;
    case 'connecting': return `Connecting to ${s.source?.url ?? 'the scorer'}…`;
    case 'error': return `Not connected: ${s.error ?? 'error'}`;
    default: return 'Not connected';
  }
}
