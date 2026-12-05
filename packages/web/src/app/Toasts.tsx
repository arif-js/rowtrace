import { useApp } from './store';
import { Icon } from '../lib/ui';

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-96 flex-col gap-2"
      role="status"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          data-testid={`toast-${t.kind}`}
          className={`pointer-events-auto flex items-start gap-2 rounded-md border px-3 py-2 shadow-md ${
            t.kind === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : t.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex-1 whitespace-pre-wrap break-words">{t.message}</div>
          <button
            className="text-slate-400 hover:text-slate-700"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss"
          >
            <Icon name="x" />
          </button>
        </div>
      ))}
    </div>
  );
}
