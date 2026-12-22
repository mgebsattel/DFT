import { lazy, type ComponentType } from 'react';

/** The page's file could not be loaded: offline before it was stored, or replaced by a new version. A reload helps. */
export class PageLoadError extends Error {}

/** A page loaded when first opened (phase 32). */
export const lazyPage = (load: () => Promise<ComponentType>) =>
  lazy(() => load().then((c) => ({ default: c }), (e: unknown) => { throw new PageLoadError(e instanceof Error ? e.message : String(e)); }));
