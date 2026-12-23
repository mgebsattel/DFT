/**
 * A stand-in for the camera scorer (phase 29): a small WebSocket server that speaks the scorer protocol and throws
 * darts with a scatter you choose. No dependencies: the WebSocket handshake and text frames are done by hand
 * (RFC 6455, text frames only, which is all the protocol needs).
 *
 * Besides the protocol it understands two simulator-only commands from the app or a test:
 *   { "type": "throw" }    throw one dart now
 *   { "type": "takeout" }  pull the darts out now
 */
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { MISS, parseSegment, type ThrowSpec } from '@dft/core';
import { SCORER_PROTOCOL, createSimulatedScorer, nextRandom } from '@dft/modes';

export interface ScorerSimOptions {
  port: number;
  host?: string;
  spec: ThrowSpec;
  seed?: number;
  /** Throw visits by itself (default true). */
  auto?: boolean;
  /** Pause before each dart of an automatic visit, ms. */
  dartMs?: number;
  /** Pause after the third dart before the takeout, ms. */
  takeoutMs?: number;
  /** Share of darts that bounce out or miss the cameras (nothing is sent for them). */
  bounceRate?: number;
  log?: (line: string) => void;
}

export interface ScorerSim { readonly port: number; close(): Promise<void> }

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(text: string): Buffer {
  const body = Buffer.from(text, 'utf8');
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x81, n])
    : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255])
    : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([head, body]);
}

/** Reads complete client frames from `buf`; returns the text messages, whether a close came, and what is left over. */
function readFrames(buf: Buffer): { texts: string[]; close: boolean; rest: Buffer } {
  const texts: string[] = [];
  let close = false;
  let off = 0;
  while (buf.length - off >= 2) {
    const op = buf[off]! & 0x0f;
    const masked = (buf[off + 1]! & 0x80) !== 0;
    let len = buf[off + 1]! & 0x7f;
    let p = off + 2;
    if (len === 126) { if (buf.length < p + 2) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (buf.length < p + 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const mask = masked ? buf.subarray(p, p + 4) : null;
    if (masked) p += 4;
    if (buf.length < p + len) break;
    const data = Buffer.from(buf.subarray(p, p + len));
    if (mask) for (let i = 0; i < data.length; i++) data[i]! ^= mask[i % 4]!;
    if (op === 0x1) texts.push(data.toString('utf8'));
    if (op === 0x8) close = true;
    off = p + len;
  }
  return { texts, close, rest: buf.subarray(off) };
}

export function startScorerSim(o: ScorerSimOptions): Promise<ScorerSim> {
  const { spec, auto = true, dartMs = 1500, takeoutMs = 2500, bounceRate = 0.03, log = () => {} } = o;
  const seed = o.seed ?? Date.now();
  const sockets = new Set<Duplex>();
  let connections = 0; // only goes up: a seed used twice would repeat dart ids, and the app ignores those
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let rng = (seed ^ 0x5bd1e995) >>> 0;
  const rand = () => { const r = nextRandom(rng); rng = r.state; return r.value; };

  const server = createServer((_req, res) => { res.writeHead(426, { 'content-type': 'text/plain' }); res.end('DFT scorer simulator: connect with a WebSocket.\n'); });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string') { socket.destroy(); return; }
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    log(`connected (${sockets.size})`);

    const scorer = createSimulatedScorer({ spec, seed: seed + ++connections });
    let aim = 'T20';
    let inVisit = 0;
    let open = true;
    const send = (m: unknown) => { if (open) socket.write(frame(JSON.stringify(m))); };
    const later = (ms: number, f: () => void) => { const t = setTimeout(() => { timers.delete(t); f(); }, ms); timers.add(t); };
    const throwOne = () => { const d = scorer.throwAt(aim); inVisit++; send(d); log(`dart at ${aim} → (${d.x}, ${d.y})`); };
    const takeout = () => { inVisit = 0; send(scorer.takeout()); log('takeout'); };
    const autoVisit = () => {
      if (!open) return;
      if (inVisit < 3) {
        later(dartMs, () => {
          if (rand() < bounceRate) { inVisit++; log('bounce-out (not sent)'); } else throwOne();
          autoVisit();
        });
      } else later(takeoutMs, () => { takeout(); autoVisit(); });
    };

    send({ type: 'hello', name: 'DFT scorer simulator', protocol: SCORER_PROTOCOL });
    if (auto) autoVisit();

    let buf: Buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      const r = readFrames(Buffer.concat([buf, chunk]));
      buf = r.rest;
      for (const t of r.texts) {
        let m: { type?: unknown; target?: unknown };
        try { m = JSON.parse(t) as typeof m; } catch { continue; }
        if (m.type === 'aim' && typeof m.target === 'string') {
          const seg = parseSegment(m.target);
          if (seg && seg !== MISS) { aim = m.target; log(`aim ${aim}`); }
        } else if (m.type === 'throw') throwOne();
        else if (m.type === 'takeout') takeout();
      }
      if (r.close) { open = false; socket.end(Buffer.from([0x88, 0])); }
    });
    const gone = () => { open = false; sockets.delete(socket); };
    socket.on('close', gone);
    socket.on('error', gone);
  });

  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(o.port, o.host ?? '0.0.0.0', () => {
      const addr = server.address();
      ok({
        port: typeof addr === 'object' && addr ? addr.port : o.port,
        close: () => new Promise<void>((done) => {
          for (const t of timers) clearTimeout(t);
          timers.clear();
          for (const s of sockets) s.destroy();
          server.close(() => done());
        }),
      });
    });
  });
}
