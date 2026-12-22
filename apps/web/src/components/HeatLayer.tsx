import { useEffect, useMemo, useState } from 'react';
import { label, segmentAt } from '@dft/core';
import { heatBandwidth, heatGrid } from '@dft/modes';
import { paintGrid, ramp } from './ramp';

/**
 * Heatmap of landing points (phase 27), drawn inside a <Dartboard>: the board is dimmed, then a smooth density on the
 * amber ramp sits on top, transparent where no darts land, so the wires and numbers still show through. The densest
 * spot gets a ring.
 */
export function HeatLayer({ points }: { points: readonly { x: number; y: number }[] }) {
  const grid = useMemo(() => heatGrid(points, { cell: 2, bandwidth: heatBandwidth(points.length) }), [points]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(grid.max > 0 ? paintGrid(grid.size, grid.values, (v) => {
      // Square-root tone mapping, so the edges of the cloud show and not just its peak; the ramp starts at a
      // visible amber (0.3) because the dimmed board underneath is already dark.
      const t = Math.sqrt(v / grid.max);
      if (t < 0.08) return null;
      const [r, g, b] = ramp(0.3 + 0.7 * t);
      return [r, g, b, Math.round(255 * Math.min(1, 0.2 + 0.95 * t))];
    }) : null);
  }, [grid]);
  const e = grid.extent;
  const peak = grid.peak;
  return (
    <g role="img" aria-label={`Heatmap of ${points.length} dart${points.length === 1 ? '' : 's'}${peak ? `: hot spot in ${label(segmentAt(peak.x, peak.y))}` : ''}`}>
      <circle r={200} className="heat-dim" />
      {url && <image href={url} x={-e} y={-e} width={2 * e} height={2 * e} preserveAspectRatio="none" className="heat-image" />}
      {peak && (
        <g className="heat-peak" aria-hidden>
          <circle cx={peak.x} cy={-peak.y} r={7} className="halo" />
          <circle cx={peak.x} cy={-peak.y} r={7} />
        </g>
      )}
    </g>
  );
}
