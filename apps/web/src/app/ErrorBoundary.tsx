import { Component, type ReactNode } from 'react';
import { PageLoadError } from './lazyPage';
import { navigate } from './router';

/** Keeps the menu usable when a page breaks (phase 31), e.g. on a damaged session. Give it a `key` per page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('Unknown error') };
  }

  override render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    const notLoaded = error instanceof PageLoadError;
    return (
      <div className="page">
        <div className="notice" role="alert" aria-label="Page error">
          <h1>{notLoaded ? 'This page could not be loaded' : 'This page could not be shown'}</h1>
          <p>
            Your data is still on this device. {notLoaded
              ? 'You may be offline, or there is a new version of the app. Reload to try again.'
              : 'If one session is damaged, History marks it and you can delete it there.'}
          </p>
          <p className="muted small">{error instanceof Error ? error.message : String(error)}</p>
          <div className="row">
            {!notLoaded && <button type="button" className="primary" onClick={() => navigate('history')}>Open History</button>}
            <button type="button" className={notLoaded ? 'primary' : undefined} onClick={() => window.location.reload()}>Reload</button>
          </div>
        </div>
      </div>
    );
  }
}
