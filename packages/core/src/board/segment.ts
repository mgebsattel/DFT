/**
 * Board segments: what a dart can hit, and what a player can aim at.
 *
 * Segments are interned: there is exactly one object per segment, so `===`
 * comparison works and segments can be used as Map keys.
 */

/** S/D/T = single/double/treble of 1–20, SB = outer bull (25), DB = bull (50, counts as a double). */
export type Ring = 'S' | 'D' | 'T' | 'SB' | 'DB' | 'MISS';

export interface Segment {
  readonly ring: Ring;
  /** 1–20 for S/D/T, null for bulls and miss. */
  readonly number: number | null;
}

/** What a player aims at. Same shape as a hit segment, different meaning. */
export type Target = Segment;

const registry = new Map<string, Segment>();

function intern(ring: Ring, number: number | null): Segment {
  const key = `${ring}${number ?? ''}`;
  let s = registry.get(key);
  if (!s) {
    s = Object.freeze({ ring, number });
    registry.set(key, s);
  }
  return s;
}

function checkNumber(n: number): void {
  if (!Number.isInteger(n) || n < 1 || n > 20) throw new RangeError(`Segment number must be 1–20, got ${n}`);
}

export const S = (n: number): Segment => (checkNumber(n), intern('S', n));
export const D = (n: number): Segment => (checkNumber(n), intern('D', n));
export const T = (n: number): Segment => (checkNumber(n), intern('T', n));
export const OUTER_BULL: Segment = intern('SB', null);
export const BULL: Segment = intern('DB', null);
export const MISS: Segment = intern('MISS', null);

export const NUMBERS: readonly number[] = Array.from({ length: 20 }, (_, i) => i + 1);

/** Every segment a player would sensibly aim at (62): S/D/T 1–20, 25 and Bull. */
export const ALL_TARGETS: readonly Segment[] = Object.freeze([
  ...NUMBERS.map(T),
  ...NUMBERS.map(D),
  ...NUMBERS.map(S),
  OUTER_BULL,
  BULL,
]);

export function scoreOf(s: Segment): number {
  switch (s.ring) {
    case 'S': return s.number!;
    case 'D': return 2 * s.number!;
    case 'T': return 3 * s.number!;
    case 'SB': return 25;
    case 'DB': return 50;
    case 'MISS': return 0;
  }
}

export const isDouble = (s: Segment): boolean => s.ring === 'D' || s.ring === 'DB';
export const isTreble = (s: Segment): boolean => s.ring === 'T';
export const isBull = (s: Segment): boolean => s.ring === 'SB' || s.ring === 'DB';

/** Short label: T20, D16, S5, 25, Bull, Miss. */
export function label(s: Segment): string {
  switch (s.ring) {
    case 'SB': return '25';
    case 'DB': return 'Bull';
    case 'MISS': return 'Miss';
    default: return `${s.ring}${s.number}`;
  }
}

/** Human description: "treble 19", "single 7", "outer bull". */
export function describe(s: Segment): string {
  switch (s.ring) {
    case 'S': return `single ${s.number}`;
    case 'D': return `double ${s.number}`;
    case 'T': return `treble ${s.number}`;
    case 'SB': return 'outer bull (25)';
    case 'DB': return 'bull';
    case 'MISS': return 'outside the scoring area';
  }
}

/**
 * Parse user input: "T20", "t20", "D16", "S5", "5" (single), "25", "SB", "Bull", "DB", "50", "BE",
 * "M", "Miss", "0". Returns null for anything that isn't a segment.
 */
export function parseSegment(text: string): Segment | null {
  const t = text.trim().toUpperCase();
  if (t === '') return null;
  if (['25', 'SB', 'OB', 'OUTER', 'OUTERBULL'].includes(t)) return OUTER_BULL;
  if (['50', 'DB', 'BULL', 'BE', 'BULLSEYE', 'DBULL'].includes(t)) return BULL;
  if (['M', 'MISS', '0', 'X', '-'].includes(t)) return MISS;
  const m = /^([SDT]?)(\d{1,2})$/.exec(t);
  if (!m) return null;
  const n = Number(m[2]);
  if (n < 1 || n > 20) return null;
  const ring = (m[1] || 'S') as 'S' | 'D' | 'T';
  return intern(ring, n);
}

/** Parse a whitespace/comma/arrow-separated list of segments, e.g. "T19 D12" or "T20, T20, Bull". */
export function parseSegments(text: string): Segment[] | null {
  const parts = text.split(/[\s,;>→-]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const out: Segment[] = [];
  for (const p of parts) {
    const s = parseSegment(p);
    if (!s) return null;
    out.push(s);
  }
  return out;
}
