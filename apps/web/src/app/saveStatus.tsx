/**
 * Failed saves (phase 31). The active profile's repositories are wrapped so that every failed write shows a note on
 * every page, instead of darts or settings silently not being stored. The newest version of each session that
 * couldn't be stored is kept, for "Try again".
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Repositories, SessionRecord } from '@dft/storage';

export interface SaveFailure {
  readonly what: 'darts' | 'start' | 'settings';
  readonly reason: string;
}

export interface SaveTracker {
  /** The same repositories, with failed writes reported. The write still rejects, so callers can react. */
  guard(repos: Repositories): Repositories;
  retry(): Promise<void>;
  dismiss(): void;
}

/** First line only: Dexie repeats the inner error on a second one. */
const reasonOf = (e: unknown) => (e instanceof Error ? e.message || e.name : String(e)).split('\n')[0]!.trim();

export function createSaveTracker(onChange: (f: SaveFailure | null) => void): SaveTracker {
  // The last write asked for per session: an older one that fails late must not count, nor be retried over a newer one.
  const latest = new Map<string, SessionRecord>();
  const failed = new Map<string, { record: SessionRecord; save(s: SessionRecord): Promise<void> }>();

  let shown: SaveFailure | null = null;
  const show = (f: SaveFailure | null) => {
    // Unsaved darts matter most: another failure doesn't replace their note.
    if (f && f.what !== 'darts' && shown?.what === 'darts') return;
    shown = f;
    onChange(f);
  };
  const savedAgain = (what: SaveFailure['what']) => { if (shown?.what === what) show(null); };

  async function store(save: (s: SessionRecord) => Promise<void>, s: SessionRecord) {
    latest.set(s.id, s);
    try {
      await save(s);
    } catch (e) {
      if (latest.get(s.id) === s) {
        const started = s.events.length > 0;
        if (started) failed.set(s.id, { record: s, save });
        show({ what: started ? 'darts' : 'start', reason: reasonOf(e) });
      }
      throw e;
    }
    if (latest.get(s.id) !== s) return;
    latest.delete(s.id);
    failed.delete(s.id);
    savedAgain('start');
    if (!failed.size) savedAgain('darts');
  }

  return {
    guard(repos) {
      const { sessions, settings } = repos;
      const reported = async <T,>(write: Promise<T>): Promise<T> => {
        try {
          const v = await write;
          savedAgain('settings');
          return v;
        } catch (e) { show({ what: 'settings', reason: reasonOf(e) }); throw e; }
      };
      return {
        ...repos,
        sessions: {
          save: (s) => store((x) => sessions.save(x), s),
          get: (id) => sessions.get(id),
          list: (q) => sessions.list(q),
          async remove(id) { await sessions.remove(id); latest.delete(id); failed.delete(id); if (!failed.size) savedAgain('darts'); },
        },
        settings: {
          load: () => settings.load(),
          save: (s) => reported(settings.save(s)),
          update: (p) => reported(settings.update(p)),
          subscribe: (l) => settings.subscribe(l),
        },
      };
    },
    async retry() {
      for (const { record, save } of [...failed.values()]) await store(save, record).catch(() => {});
    },
    dismiss() { show(null); },
  };
}

const SaveContext = createContext<{ tracker: SaveTracker; failure: SaveFailure | null } | null>(null);

export function SaveStatusProvider({ children }: { children: ReactNode }) {
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [tracker] = useState(() => createSaveTracker(setFailure));
  const value = useMemo(() => ({ tracker, failure }), [tracker, failure]);
  return <SaveContext.Provider value={value}>{children}</SaveContext.Provider>;
}

function useSaveStatus() {
  const s = useContext(SaveContext);
  if (!s) throw new Error('useSaveStatus needs a <SaveStatusProvider>');
  return s;
}

export const useSaveTracker = (): SaveTracker => useSaveStatus().tracker;

const TEXT: Record<SaveFailure['what'], string> = {
  darts: 'Your last darts could not be saved on this device. Keep the app open and try again.',
  start: 'The session could not be started, because it could not be saved on this device.',
  settings: 'Your settings could not be saved on this device.',
};

/** The note about a failed save, above every page until it is saved or closed. */
export function SaveNotice() {
  const { tracker, failure } = useSaveStatus();
  if (!failure) return null;
  return (
    <div className="notice" role="alert" aria-label="Not saved">
      <p><strong>Not saved.</strong> {TEXT[failure.what]} <span className="muted small">({failure.reason})</span></p>
      <div className="row">
        {failure.what === 'darts'
          ? <button type="button" className="primary small" onClick={() => void tracker.retry()}>Try again</button>
          : <button type="button" className="small" onClick={() => tracker.dismiss()}>Close</button>}
      </div>
    </div>
  );
}
