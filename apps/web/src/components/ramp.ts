/**
 * The app's sequential colour ramp for magnitudes on the board (phases 26 and 27): one hue (amber), from dark to
 * bright, so low values sink into the dark surface and the high ones glow. t in 0..1, returns RGB 0..255.
 */
export function ramp(t: number): [number, number, number] {
  const h = 42 / 360, s = 0.25 + 0.7 * t, l = 0.1 + 0.55 * t;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (x: number) => {
    x = (x + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** CSS gradient of the ramp, for legends. */
export const RAMP_CSS = `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${ramp(t).map(Math.round).join(',')})`).join(',')})`;

/** Paint a grid of values (row-major, row 0 at the top) as an image; null where canvas is unavailable (tests). */
export function paintGrid(size: number, values: ArrayLike<number>, colour: (v: number) => [number, number, number, number] | null): string | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = c.getContext('2d'); } catch { ctx = null; }
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  for (let k = 0; k < size * size; k++) {
    const rgba = colour(values[k]!);
    if (!rgba) continue;
    img.data[4 * k] = rgba[0]; img.data[4 * k + 1] = rgba[1]; img.data[4 * k + 2] = rgba[2]; img.data[4 * k + 3] = rgba[3];
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}
