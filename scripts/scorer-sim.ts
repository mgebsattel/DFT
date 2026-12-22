/**
 * Runs the camera scorer simulator (phase 29) until you stop it:
 *
 *   npm run scorer-sim                        # port 8765, club-level scatter (17 mm), a visit every few seconds
 *   npm run scorer-sim -- --port 9000 --sigma 11 --manual
 *
 * In the app: Camera → Scorer on your network → ws://localhost:8765 (or this computer's address from a phone).
 */
import { startScorerSim } from './scorer-sim/server';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const port = Number(opt('port') ?? 8765);
const sigma = Number(opt('sigma') ?? 17);
const manual = args.includes('--manual');

const sim = await startScorerSim({
  port,
  spec: { sx: sigma, sy: sigma, bx: 0, by: 0 },
  auto: !manual,
  log: (line) => console.log(`${new Date().toLocaleTimeString()}  ${line}`),
});
console.log(`DFT scorer simulator on ws://localhost:${sim.port} (scatter ${sigma} mm${manual ? ', manual' : ''}). Ctrl+C to stop.`);
process.on('SIGINT', () => { void sim.close().then(() => process.exit(0)); });
