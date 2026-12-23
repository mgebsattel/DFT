/** Phase 34 – screen stays on, camera reconnects: the parts without a browser. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startScorerSim, type ScorerSim } from '../../scripts/scorer-sim/server';

let sim: ScorerSim | null = null;
afterEach(async () => { await sim?.close(); sim = null; });

/** Connects, throws one dart, returns its id and closes the connection. */
function oneDart(port: number): Promise<string> {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    let id = '';
    ws.onopen = () => ws.send(JSON.stringify({ type: 'throw' }));
    ws.onerror = () => fail(new Error('no connection'));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { type: string; id?: string };
      if (m.type === 'dart') { id = m.id ?? ''; ws.close(); }
    };
    ws.onclose = () => ok(id);
  });
}

describe('Phase 34 – reconnecting', () => {
  it('the scorer simulator never repeats a dart id after a reconnect (the app would ignore the dart)', async () => {
    sim = await startScorerSim({ port: 0, host: '127.0.0.1', spec: { sx: 17, sy: 17, bx: 0, by: 0 }, seed: 5, auto: false });
    const ids = [await oneDart(sim.port), await oneDart(sim.port), await oneDart(sim.port)];
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(3);
  });
});

describe('Phase 34 – dependencies', () => {
  it('apps/web declares every package it imports', () => {
    const root = 'apps/web/src';
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    const used = new Set<string>();
    for (const f of files) {
      for (const [, from] of readFileSync(join(root, f), 'utf8').matchAll(/(?:from|import\()\s*'([@a-z][\w@/:-]*)'/g)) {
        if (from!.startsWith('virtual:')) continue;
        used.add(from!.split('/').slice(0, from!.startsWith('@') ? 2 : 1).join('/'));
      }
    }
    const { dependencies } = JSON.parse(readFileSync('apps/web/package.json', 'utf8')) as { dependencies: Record<string, string> };
    expect(used).toContain('react-dom');
    expect([...used].filter((u) => !(u in dependencies))).toEqual([]);
  });
});
