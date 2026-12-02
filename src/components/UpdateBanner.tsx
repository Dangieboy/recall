import { useEffect, useState } from 'react';
import { watchForUpdates } from '../lib/appUpdate';
import { t } from '../i18n';

/** Offers to load a new deployment. Not active in development. */
export function UpdateBanner() {
  const [available, setAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    const watcher = watchForUpdates(() => setAvailable(true));
    return () => watcher.stop();
  }, []);

  if (!available || dismissed) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-50 flex items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg md:left-auto md:right-4 md:w-96 dark:bg-slate-100 dark:text-slate-900"
    >
      <span className="flex-1">{t.update.available}</span>
      <button type="button" onClick={() => setDismissed(true)} className="min-h-10 rounded-lg px-2 text-slate-300 hover:text-white dark:text-slate-600 dark:hover:text-slate-900">
        {t.update.later}
      </button>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="min-h-10 rounded-lg bg-indigo-500 px-3 font-semibold text-white hover:bg-indigo-400"
      >
        {t.update.reload}
      </button>
    </div>
  );
}
