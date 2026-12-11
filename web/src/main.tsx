import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Spec Council UI error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
          <div className="max-w-lg space-y-3 rounded-xl border border-red-500/30 bg-zinc-900 p-5">
            <h2 className="text-sm font-semibold text-red-300">UI Render Error</h2>
            <p className="font-mono text-xs text-zinc-300">{this.state.error.message}</p>
            <p className="text-xs text-zinc-500">
              If you just updated and rebuilt Spec Council, restart your running <code>spec-council</code> server process and reload.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
