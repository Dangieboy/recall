import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSyncStatus } from '../../features/study/sync';
import { t } from '../../i18n';

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Thin status line: offline state, pending or failed sync. Hidden when all is well. */
export function SyncBanner() {
  const online = useOnline();
  const sync = useSyncStatus();

  if (online && sync.failed === 0 && sync.pending === 0) return null;

  const text = !online
    ? t.sync.offline
    : sync.failed > 0
      ? t.sync.failed(sync.failed)
      : sync.syncing
        ? t.sync.syncing
        : t.sync.pending(sync.pending);
  const tone =
    sync.failed > 0
      ? 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-950 dark:text-red-200 dark:ring-red-900'
      : 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-900';

  return (
    <div role="status" className={`mb-4 flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ring-1 ${tone}`}>
      <span>{text}</span>
      {online && (sync.failed > 0 || sync.pending > 0) && (
        <Link to="/settings" className="shrink-0 font-semibold underline">
          {t.settings.title}
        </Link>
      )}
    </div>
  );
}
