import { visitsPerFinish, type CheckoutDrillConfig } from '@dft/modes';

export function describeConfig(c: CheckoutDrillConfig): string {
  const finishes =
    c.source.kind === 'fixed' ? `Finish ${c.source.score}`
    : c.source.kind === 'weighted' ? (c.source.chosen ? `Chosen finishes · ${c.source.min}–${c.source.max}` : `Weakest first · ${c.source.min}–${c.source.max}`)
    : `${c.source.min}–${c.source.max}`;
  const style = c.style === 'quiz' ? 'Quiz' : c.style === 'sim' ? 'Simulated' : 'At the board';
  const darts = c.dartsPerVisit * visitsPerFinish(c);
  const extras = [`${darts} dart${darts === 1 ? '' : 's'}`];
  if (c.outRule !== 'double') extras.push(`${c.outRule} out`);
  return `${style} · ${finishes} · ${extras.join(' · ')}`;
}
