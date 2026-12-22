/**
 * Phase 29 – camera input: one message format for an automatic scorer (cameras on a Raspberry Pi or PC, later),
 * turning its dart positions into darts, a simulated scorer that throws with your scatter, and a WebSocket
 * simulator that stands in for the real scorer on the network.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { RING_RADIUS, aimPoint, parseSegment, pointAt } from '@dft/core';
import {
  LOW_CONFIDENCE, SCORER_PROTOCOL, createSimulatedScorer, missedDarts, parseScorerMessage, sampleLanding, scorerDart, scorerUrlProblem,
} from '@dft/modes';
import { startScorerSim, type ScorerSim } from '../../scripts/scorer-sim/server';

describe('Phase 29 – scorer messages', () => {
  it('reads darts, takeouts, hello and errors, from JSON text or objects', () => {
    expect(parseScorerMessage('{"type":"dart","x":1.5,"y":-3,"confidence":0.9,"id":"a1"}')).toEqual({ type: 'dart', x: 1.5, y: -3, confidence: 0.9, id: 'a1' });
    expect(parseScorerMessage({ type: 'dart', x: 0, y: 100 })).toEqual({ type: 'dart', x: 0, y: 100 });
    expect(parseScorerMessage('{"type":"takeout"}')).toEqual({ type: 'takeout' });
    expect(parseScorerMessage({ type: 'hello', name: 'Pi scorer', protocol: 1 })).toEqual({ type: 'hello', name: 'Pi scorer', protocol: 1 });
    expect(parseScorerMessage({ type: 'error', message: 'Camera 2 lost' })).toEqual({ type: 'error', message: 'Camera 2 lost' });
    expect(SCORER_PROTOCOL).toBe(1);
  });

  it('refuses anything it cannot trust and keeps confidence between 0 and 1', () => {
    for (const bad of ['not json', '[]', 'null', { type: 'dart', x: 'a', y: 1 }, { type: 'dart', x: Number.NaN, y: 0 }, { type: 'dart', x: 1 }, { type: 'boom' }, { x: 1, y: 2 }, 42]) {
      expect(parseScorerMessage(bad as never)).toBeNull();
    }
    expect(parseScorerMessage({ type: 'dart', x: 0, y: 0, confidence: 3 })).toMatchObject({ confidence: 1 });
    expect(parseScorerMessage({ type: 'dart', x: 0, y: 0, confidence: -1 })).toMatchObject({ confidence: 0 });
    expect(parseScorerMessage({ type: 'error' })).toEqual({ type: 'error', message: 'Scorer error' });
  });

  it('turns a position in board mm into the dart the app records', () => {
    const t20 = pointAt(20, RING_RADIUS.T);
    expect(scorerDart({ type: 'dart', ...t20 })).toEqual({ hit: 'T20', at: t20, check: false });
    expect(scorerDart({ type: 'dart', x: 0, y: 0 }).hit).toBe('Bull');
    expect(scorerDart({ type: 'dart', x: 0, y: 12 }).hit).toBe('25');
    expect(scorerDart({ type: 'dart', x: 0, y: 300 }).hit).toBe('Miss');
    expect(scorerDart({ type: 'dart', ...pointAt(3, RING_RADIUS.D) }).hit).toBe('D3');
    // A dart the scorer is unsure about is recorded but flagged for a check.
    expect(scorerDart({ type: 'dart', ...t20, confidence: LOW_CONFIDENCE - 0.01 }).check).toBe(true);
    expect(scorerDart({ type: 'dart', ...t20, confidence: LOW_CONFIDENCE }).check).toBe(false);
  });

  it('counts darts that were never seen when the darts are pulled out', () => {
    expect(missedDarts(0)).toBe(0); // nothing thrown: no visit
    expect(missedDarts(1)).toBe(2);
    expect(missedDarts(2)).toBe(1);
    expect(missedDarts(3)).toBe(0);
    expect(missedDarts(4)).toBe(0);
  });

  it('warns about scorer addresses a browser will not reach', () => {
    expect(scorerUrlProblem('http://pi.local:8765', 'http:')).toMatch(/ws:\/\/ or wss:\/\//);
    expect(scorerUrlProblem('', 'http:')).toMatch(/ws:\/\/ or wss:\/\//);
    expect(scorerUrlProblem('ws://192.168.1.20:8765', 'http:')).toBeNull();
    expect(scorerUrlProblem('wss://darts.example.com', 'https:')).toBeNull();
    expect(scorerUrlProblem('ws://192.168.1.20:8765', 'https:')).toMatch(/blocks/i);
    expect(scorerUrlProblem('ws://localhost:8765', 'https:')).toMatch(/may/i);
  });
});

describe('Phase 29 – simulated scorer', () => {
  const spec = { sx: 12, sy: 18, bx: 3, by: -4 };

  it('throws around the aim with your scatter shape and bias', () => {
    let k = 1;
    const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647; };
    const aim = aimPoint(parseSegment('T20')!);
    const pts = Array.from({ length: 4000 }, () => sampleLanding(spec, 'T20', rnd(), rnd()));
    const mean = (f: (p: { x: number; y: number }) => number) => pts.reduce((s, p) => s + f(p), 0) / pts.length;
    const mx = mean((p) => p.x), my = mean((p) => p.y);
    expect(mx - aim.x).toBeCloseTo(3, 0);
    expect(my - aim.y).toBeCloseTo(-4, 0);
    const sd = (f: (p: { x: number; y: number }) => number, m: number) => Math.sqrt(mean((p) => (f(p) - m) ** 2));
    expect(sd((p) => p.x, mx)).toBeGreaterThan(11);
    expect(sd((p) => p.x, mx)).toBeLessThan(13);
    expect(sd((p) => p.y, my)).toBeGreaterThan(17);
    expect(sd((p) => p.y, my)).toBeLessThan(19);
  });

  it('sends darts as a real scorer would, the same for the same seed', () => {
    const a = createSimulatedScorer({ spec, seed: 7 });
    const b = createSimulatedScorer({ spec, seed: 7 });
    const darts = [a.throwAt('D16'), a.throwAt('D16'), a.throwAt('Bull')];
    expect(darts).toEqual([b.throwAt('D16'), b.throwAt('D16'), b.throwAt('Bull')]);
    for (const d of darts) {
      expect(parseScorerMessage(JSON.stringify(d))).toEqual(d);
      expect(d.confidence).toBeGreaterThanOrEqual(LOW_CONFIDENCE);
    }
    expect(new Set(darts.map((d) => d.id)).size).toBe(3);
    expect(a.takeout()).toEqual({ type: 'takeout' });
    expect(() => a.throwAt('X99')).toThrow();
  });
});

describe('Phase 29 – WebSocket simulator', () => {
  let sim: ScorerSim | null = null;
  afterEach(async () => { await sim?.close(); sim = null; });

  async function connect(port: number) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const inbox: unknown[] = [];
    const waiters: (() => void)[] = [];
    ws.addEventListener('message', (e) => { inbox.push(JSON.parse(String(e.data))); waiters.splice(0).forEach((w) => w()); });
    await new Promise<void>((ok, fail) => { ws.addEventListener('open', () => ok()); ws.addEventListener('error', () => fail(new Error('no connection'))); });
    const next = async () => {
      while (!inbox.length) await new Promise<void>((ok) => waiters.push(ok));
      return inbox.shift() as Record<string, unknown>;
    };
    return { ws, next, send: (m: unknown) => ws.send(JSON.stringify(m)) };
  }

  it('says hello, throws on request at the aim it was sent, and reports a takeout', async () => {
    sim = await startScorerSim({ port: 0, spec: { sx: 2, sy: 2, bx: 0, by: 0 }, seed: 3, auto: false });
    const c = await connect(sim.port);
    expect(await c.next()).toEqual({ type: 'hello', name: 'DFT scorer simulator', protocol: SCORER_PROTOCOL });
    c.send({ type: 'throw' });
    const first = parseScorerMessage(await c.next() as never);
    expect(first?.type).toBe('dart');
    expect(scorerDart(first as never).hit).toBe('T20'); // default aim, 2 mm scatter
    c.send({ type: 'aim', target: 'D7' });
    c.send({ type: 'throw' });
    expect(scorerDart(parseScorerMessage(await c.next() as never) as never).hit).toBe('D7');
    c.send({ type: 'takeout' });
    expect(await c.next()).toEqual({ type: 'takeout' });
    c.ws.close();
  });

  it('carries long messages and ignores what it does not understand', async () => {
    sim = await startScorerSim({ port: 0, spec: { sx: 2, sy: 2, bx: 0, by: 0 }, seed: 3, auto: false });
    const c = await connect(sim.port);
    await c.next();
    c.send({ type: 'aim', target: 'D20', note: 'x'.repeat(300) }); // > 125 bytes: extended frame length
    c.send({ type: 'nonsense' });
    c.send({ type: 'throw' });
    expect(scorerDart(parseScorerMessage(await c.next() as never) as never).hit).toBe('D20');
    c.ws.close();
  });

  it('throws visits by itself: three darts, then the takeout', async () => {
    sim = await startScorerSim({ port: 0, spec: { sx: 2, sy: 2, bx: 0, by: 0 }, seed: 3, auto: true, dartMs: 5, takeoutMs: 5, bounceRate: 0 });
    const c = await connect(sim.port);
    await c.next();
    const got = [await c.next(), await c.next(), await c.next(), await c.next()];
    expect(got.map((m) => m.type)).toEqual(['dart', 'dart', 'dart', 'takeout']);
    c.ws.close();
  });
});
