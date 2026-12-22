import { Component, type ReactNode } from 'react';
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
    return (
      <div className="page">
        <div className="notice" role="alert" aria-label="Page error">
          <h1>This page could not be shown</h1>
          <p>Your data is still on this device. If one session is damaged, History marks it and you can delete it there.</p>
          <p className="muted small">{error instanceof Error ? error.message : String(error)}</p>
          <div className="row">
            <button type="button" className="primary" onClick={() => navigate('history')}>Open History</button>
            <button type="button" onClick={() => window.location.reload()}>Reload</button>
          </div>
        </div>
      </div>
    );
  }
}
