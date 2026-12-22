/**
 * Camera input (phase 29): the messages an automatic scorer sends, how its dart positions become darts, and a
 * simulated scorer that throws with your scatter. A real scorer (cameras on a Raspberry Pi or PC) only has to send
 * these messages over a WebSocket; see `docs/SCORER-PROTOCOL.md`.
 */
import { aimPoint, label, parseSegment, segmentAt, MISS, type ThrowSpec } from '@dft/core';
import { nextRandom } from '../rng';

/** Version of the message format. A scorer says which one it speaks in its hello. */
export const SCORER_PROTOCOL = 1;

/** Below this confidence a dart is still recorded, but the app asks you to check it. */
export const LOW_CONFIDENCE = 0.6;

/** Scorer → app. Positions are board millimetres: centre (0, 0), x to the right, y up (20 at the top). */
export type ScorerMessage =
  | { readonly type: 'hello'; readonly name?: string; readonly protocol?: number }
  | { readonly type: 'dart'; readonly x: number; readonly y: number; readonly confidence?: number; readonly id?: string }
  | { readonly type: 'takeout' }
  | { readonly type: 'error'; readonly message: string };

export type ScorerDartMessage = Extract<ScorerMessage, { type: 'dart' }>;

/** App → scorer (optional for a real scorer): where you are aiming next, e.g. `{ type: 'aim', target: 'T20' }`. */
export interface ScorerAimMessage { readonly type: 'aim'; readonly target: string }

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A scorer message from JSON text or a parsed object, or null for anything malformed. */
export function parseScorerMessage(raw: unknown): ScorerMessage | null {
  let m: unknown = raw;
  if (typeof raw === 'string') {
    try { m = JSON.parse(raw); } catch { return null; }
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  switch (o.type) {
    case 'dart': {
      if (!num(o.x) || !num(o.y)) return null;
      return {
        type: 'dart', x: o.x, y: o.y,
        ...(num(o.confidence) ? { confidence: Math.min(1, Math.max(0, o.confidence)) } : {}),
        ...(typeof o.id === 'string' ? { id: o.id } : {}),
      };
    }
    case 'takeout': return { type: 'takeout' };
    case 'hello': return {
      type: 'hello',
      ...(typeof o.name === 'string' ? { name: o.name } : {}),
      ...(num(o.protocol) ? { protocol: o.protocol } : {}),
    };
    case 'error': return { type: 'error', message: typeof o.message === 'string' && o.message ? o.message : 'Scorer error' };
    default: return null;
  }
}

/** The dart the app records for a scorer's dart: segment label, position, and whether to ask you to check it. */
export function scorerDart(m: ScorerDartMessage): { hit: string; at: { x: number; y: number }; check: boolean } {
  return { hit: label(segmentAt(m.x, m.y)), at: { x: m.x, y: m.y }, check: m.confidence !== undefined && m.confidence < LOW_CONFIDENCE };
}

/** Darts of a visit the cameras never saw (bounced out, or off the board) when the darts are pulled out. */
export function missedDarts(seen: number): number {
  return seen > 0 && seen < 3 ? 3 - seen : 0;
}

/**
 * Why a browser may not reach a scorer address, or null. A page served over https (GitHub Pages) can't open a
 * plain ws:// connection to another machine; Safari also refuses ws://localhost there.
 */
export function scorerUrlProblem(url: string, pageProtocol: string): string | null {
  const u = url.trim();
  if (!/^wss?:\/\/[^\s/]+/i.test(u)) return 'The address must start with ws:// or wss://, e.g. ws://192.168.1.20:8765.';
  if (pageProtocol === 'https:' && /^ws:\/\//i.test(u)) {
    const host = u.slice(5).split(/[/:]/)[0]!.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[') return 'This page is https: some browsers (Safari) may refuse ws://localhost. Use wss:// if it fails.';
    return 'This page is https: the browser blocks plain ws:// to another machine. Give the scorer a wss:// address (a certificate), or open the app over http from the scorer itself.';
  }
  return null;
}

/** Where a dart aimed at `aim` lands with scatter `spec`, for two uniform random numbers (Box–Muller). */
export function sampleLanding(spec: ThrowSpec, aim: string, u1: number, u2: number): { x: number; y: number } {
  const seg = parseSegment(aim);
  if (!seg || seg === MISS) throw new RangeError(`Can't aim at ${aim}`);
  const p = aimPoint(seg);
  const r = Math.sqrt(-2 * Math.log(Math.max(u1, 1e-12)));
  const t = 2 * Math.PI * u2;
  return { x: p.x + spec.bx + spec.sx * r * Math.cos(t), y: p.y + spec.by + spec.sy * r * Math.sin(t) };
}

export interface SimulatedScorer {
  /** A dart message for a dart aimed at `aim` (a label such as 'T20'). */
  throwAt(aim: string): ScorerDartMessage;
  takeout(): { type: 'takeout' };
}

/** A scorer without cameras: darts drawn from your scatter (seeded, so tests can repeat it). */
export function createSimulatedScorer({ spec, seed = Date.now() }: { spec: ThrowSpec; seed?: number }): SimulatedScorer {
  let state = seed >>> 0;
  let n = 0;
  const rand = () => { const r = nextRandom(state); state = r.state; return r.value; };
  return {
    throwAt(aim) {
      const at = sampleLanding(spec, aim, rand(), rand());
      const round = (v: number) => Math.round(v * 10) / 10;
      return { type: 'dart', x: round(at.x), y: round(at.y), confidence: Math.round((0.8 + 0.2 * rand()) * 100) / 100, id: `sim-${seed >>> 0}-${++n}` };
    },
    takeout: () => ({ type: 'takeout' }),
  };
}
