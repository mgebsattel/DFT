/**
 * CSV export (phase 25): your darts and sessions as spreadsheets for your own analysis. Plain RFC 4180 CSV: comma
 * separated, dot decimals, CRLF line ends, cells quoted only when needed. The web app adds a UTF-8 byte-order mark so
 * Excel reads the en dashes and "Ø" right.
 */
import { parseSegment, scoreOf, type ThrowModel } from '@dft/core';
import { thrownDarts } from '../calibration';
import { MODE_REGISTRY } from '../registry';
import type { DatedSession } from '../progress/progress';

export type CsvCell = string | number | boolean | null | undefined;

export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  const cell = (v: CsvCell): string => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'boolean' ? (v ? '1' : '0') : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export interface CsvOptions {
  readonly model: ThrowModel;
  /** Local date (yyyy-mm-dd) and time (hh:mm) of a timestamp. */
  readonly dayOf: (ts: number) => string;
  readonly timeOf: (ts: number) => string;
  /** Adds a first "profile" column (exports of every profile). */
  readonly profileOf?: (s: DatedSession) => string;
}

const modeName = (id: string) => MODE_REGISTRY.find((m) => m.id === id)?.name ?? id;
const round = (v: number, digits: number) => Number(v.toFixed(digits));
const oldestFirst = (sessions: readonly DatedSession[]) => [...sessions].sort((a, b) => a.createdAt - b.createdAt);

interface DartFacts { aimed: boolean; onTarget: boolean; predicted: number | null; points: number | null }

function factsOf(d: { aim: string | null; hit: string }, model: ThrowModel): DartFacts {
  const aim = d.aim ? parseSegment(d.aim) : null;
  const hit = parseSegment(d.hit);
  const aimed = !!aim && aim.ring !== 'MISS';
  return { aimed, onTarget: aimed && hit === aim, predicted: aimed ? model.p(aim!, aim!) : null, points: hit ? scoreOf(hit) : null };
}

/** One row per thrown dart, oldest session first. Quiz rounds and simulated darts were never thrown and stay out. */
export function dartsCsv(sessions: readonly DatedSession[], o: CsvOptions): string {
  const rows: CsvCell[][] = [[
    ...(o.profileOf ? ['profile'] : []),
    'session', 'date', 'time', 'mode', 'dart', 'visit', 'dart_in_visit', 'aim', 'hit', 'on_target', 'points', 'predicted', 'x_mm', 'y_mm',
  ]];
  for (const s of oldestFirst(sessions)) {
    let visit = 0;
    let prev = Infinity;
    thrownDarts(s).forEach((d, i) => {
      if (d.dartInVisit <= prev) visit++;
      prev = d.dartInVisit;
      const f = factsOf(d, o.model);
      rows.push([
        ...(o.profileOf ? [o.profileOf(s)] : []),
        s.id, o.dayOf(s.createdAt), o.timeOf(s.createdAt), modeName(s.modeId),
        i + 1, visit, d.dartInVisit + 1, d.aim, d.hit,
        f.aimed ? f.onTarget : null, f.points, f.predicted === null ? null : round(f.predicted, 3),
        d.at ? round(d.at.x, 1) : null, d.at ? round(d.at.y, 1) : null,
      ]);
    });
  }
  return toCsv(rows);
}

export interface SessionsCsvOptions extends CsvOptions {
  /** What the session was, as History shows it ("At the board · 41–100 · 3 darts"). */
  readonly describe?: (s: DatedSession) => string;
  /** Its result, as History shows it ("7/10", "Ø 54.3"). */
  readonly result?: (s: DatedSession) => string;
}

/** One row per session, oldest first: thrown darts, how many hit their aim, against prediction, and the result. */
export function sessionsCsv(sessions: readonly DatedSession[], o: SessionsCsvOptions): string {
  const rows: CsvCell[][] = [[
    ...(o.profileOf ? ['profile'] : []),
    'session', 'date', 'time', 'mode', 'description', 'finished', 'minutes', 'darts', 'aimed', 'on_target', 'hit_rate', 'predicted', 'result',
  ]];
  for (const s of oldestFirst(sessions)) {
    const darts = thrownDarts(s);
    let aimed = 0, on = 0, e = 0;
    for (const d of darts) {
      const f = factsOf(d, o.model);
      if (!f.aimed) continue;
      aimed++; e += f.predicted!;
      if (f.onTarget) on++;
    }
    const minutes = s.updatedAt !== undefined && s.updatedAt > s.createdAt ? Math.round((s.updatedAt - s.createdAt) / 60_000) : null;
    rows.push([
      ...(o.profileOf ? [o.profileOf(s)] : []),
      s.id, o.dayOf(s.createdAt), o.timeOf(s.createdAt), modeName(s.modeId), o.describe?.(s) ?? modeName(s.modeId),
      !!s.finished, minutes, darts.length, aimed, on,
      aimed ? round(on / aimed, 3) : null, aimed ? round(e / aimed, 3) : null, o.result?.(s) ?? null,
    ]);
  }
  return toCsv(rows);
}
