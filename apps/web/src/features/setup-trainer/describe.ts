import type { SetupDrillConfig } from '@dft/modes';

export function describeSetupConfig(c: SetupDrillConfig): string {
  const range = c.scores ? (c.scores.length > 3 ? `${c.scores.length} chosen scores` : c.scores.join(', ')) : `${c.min}–${c.max}${c.includeBogeys ? ' + bogeys' : ''}`;
  return `Setup · ${range} · ${c.style === 'quiz' ? 'Quiz' : 'Board'}`;
}
