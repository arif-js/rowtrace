import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error?: Error;
}

/** Catches render errors so a single bad node never leaves the app on a blank screen. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('rowtrace render error', error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="flex h-full items-center justify-center p-8">
          <div className="max-w-lg rounded-lg border border-red-200 bg-white p-6 shadow-sm">
            <h1 className="mb-2 text-lg font-semibold">Something went wrong</h1>
            <p className="mb-3 text-slate-600">
              rowtrace hit an unexpected error while drawing this screen. Your project data is still
              stored in this browser.
            </p>
            <pre className="mb-4 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-[12px] text-slate-700">
              {this.state.error.message}
            </pre>
            <div className="flex gap-2">
              <button className="btn" onClick={() => this.setState({ error: undefined })}>
                Try again
              </button>
              <button className="btn" onClick={() => location.reload()}>
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
