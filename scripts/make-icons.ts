/**
 * Renders the app icons (PNG) from the logo's shapes (apps/web/public/icon-v2.svg) without extra dependencies:
 * 4×4 supersampling per pixel and a minimal PNG encoder (Node's zlib). Run: npx tsx scripts/make-icons.ts
 *
 * - icon-192-v2.png, icon-512-v2.png: the logo as drawn (rounded corners, transparent outside).
 * - icon-maskable-512-v2.png: full-bleed background, logo inside the 80% safe zone (Android adaptive icons).
 * - apple-touch-icon-v2.png (180): full square, no transparency (iOS rounds the corners itself).
 *
 * The file names carry a version (-v2): when the logo changes, bump it here, in apps/web/index.html and in
 * apps/web/vite.config.ts, and rename the files. Phones and the offline cache keep old icons under an unchanged name.
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

type RGBA = [number, number, number, number];
const hex = (h: string): RGBA => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const BG = hex('#0f1714');

/** Colour of the logo at (x, y) in the SVG's 512×512 space, or null outside it. */
function logo(x: number, y: number, roundCorners: boolean): RGBA | null {
  if (x < 0 || y < 0 || x > 512 || y > 512) return null;
  if (roundCorners) {
    const r = 96;
    const cx = Math.min(Math.max(x, r), 512 - r);
    const cy = Math.min(Math.max(y, r), 512 - r);
    if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return null;
  }
  const d = Math.hypot(x - 256, y - 256);
  if (d <= 10) return hex('#c8423b');
  if (d <= 26) return hex('#3f9a6b');
  if (d >= 81 && d <= 103) return hex('#c8423b');
  if (d >= 139 && d <= 161) return hex('#3f9a6b');
  if (d >= 185 && d <= 195) return hex('#e8e2d0');
  if (d <= 190) return hex('#1d2b25');
  return BG;
}

/** Render at `size` px; `scale` shrinks the logo around the centre (maskable safe zone); `fill` paints the background. */
function render(size: number, o: { roundCorners: boolean; scale?: number; fill?: boolean }): Buffer {
  const S = 4;
  const scale = o.scale ?? 1;
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const u = ((i + (sx + 0.5) / S) / size) * 512;
          const v = ((j + (sy + 0.5) / S) / size) * 512;
          const c = logo(256 + (u - 256) / scale, 256 + (v - 256) / scale, o.roundCorners) ?? (o.fill ? BG : null);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a += 255; }
        }
      }
      const n = S * S;
      const k = (j * size + i) * 4;
      // Colour averaged over covered samples (premultiplied → straight alpha).
      px[k] = a ? Math.round((r * 255) / a) : 0;
      px[k + 1] = a ? Math.round((g * 255) / a) : 0;
      px[k + 2] = a ? Math.round((b * 255) / a) : 0;
      px[k + 3] = Math.round(a / n);
    }
  }
  return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf: Buffer): number {
  let c = -1;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size: number, rgba: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = join(import.meta.dirname, '../apps/web/public');
const files: [string, Buffer][] = [
  ['icon-192-v2.png', render(192, { roundCorners: true })],
  ['icon-512-v2.png', render(512, { roundCorners: true })],
  ['icon-maskable-512-v2.png', render(512, { roundCorners: false, scale: 0.8, fill: true })],
  ['apple-touch-icon-v2.png', render(180, { roundCorners: false, fill: true })],
];
for (const [name, data] of files) {
  writeFileSync(join(out, name), data);
  console.log(`${name}  ${(data.length / 1024).toFixed(1)} KB`);
}
