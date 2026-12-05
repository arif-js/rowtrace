import { useEffect } from 'react';
import { useApp } from './store';
import { Landing } from './Landing';
import { Workspace } from './Workspace';
import { Toasts } from './Toasts';
import { Logo } from '../lib/ui';

function browserSupport(): string | null {
  if (typeof WebAssembly !== 'object')
    return 'This browser does not support WebAssembly, which rowtrace needs to run DuckDB. Use a current Chrome, Edge or Firefox.';
  if (typeof Worker === 'undefined')
    return 'This browser does not support Web Workers. Use a current Chrome, Edge or Firefox.';
  return null;
}

export function App() {
  const { ready, bootError, project, init } = useApp();
  const unsupported = browserSupport();
  useEffect(() => {
    if (!unsupported) void init();
  }, [init, unsupported]);

  if (unsupported || bootError) {
    return (
      <div className="flex h-full items-center justify-center bg-paper p-8">
        <div className="max-w-lg rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
          <h1 className="mb-2 text-lg font-semibold text-ink">rowtrace cannot start</h1>
          <p className="text-muted">{unsupported ?? bootError}</p>
        </div>
      </div>
    );
  }
  if (!ready) {
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-3 bg-paper text-muted"
        data-testid="booting"
      >
        <Logo className="h-7 w-7 animate-pulse" />
        <span className="text-[13px]">Starting DuckDB in your browser...</span>
      </div>
    );
  }
  return (
    <>
      {project ? <Workspace /> : <Landing />}
      <Toasts />
    </>
  );
}
