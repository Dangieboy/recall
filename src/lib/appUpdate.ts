import { onResume } from './resume';

/**
 * Notices a new deployment. Every build writes version.json next to
 * index.html; the running app compares it with the version it was built as.
 */

export const RUNNING_VERSION = __APP_VERSION__;
const CHECK_EVERY_MS = 30 * 60_000;

/** Directory of the app (works under a subpath such as /recall/). */
export function versionUrl(href: string): string {
  const u = new URL(href);
  u.hash = '';
  u.search = '';
  return new URL('version.json', u).href;
}

export async function fetchDeployedVersion(fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(`${versionUrl(window.location.href)}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: unknown };
    return typeof data.version === 'string' ? data.version : null;
  } catch {
    return null; // offline: try again later
  }
}

export function isUpdate(deployed: string | null, running: string): boolean {
  return deployed !== null && deployed !== running;
}

/** Card editor (`#/cards/new`, `#/cards/<id>`): reloading would lose the draft. */
export function hasUnsavedWork(hash: string): boolean {
  return /^#\/cards\/[^/?]+/.test(hash);
}

export interface UpdateWatcher {
  stop: () => void;
}

/**
 * Checks shortly after start, every 30 minutes and when the app resumes.
 * A known update is applied right away on the next resume (the user was away,
 * nothing to interrupt) unless a card is being edited; otherwise `onAvailable`
 * lets the UI offer a reload.
 */
export function watchForUpdates(onAvailable: () => void, reload: () => void = () => window.location.reload()): UpdateWatcher {
  let available = false;
  let stopped = false;

  const check = async () => {
    if (available || stopped) return;
    const deployed = await fetchDeployedVersion();
    if (stopped || !isUpdate(deployed, RUNNING_VERSION)) return;
    available = true;
    onAvailable();
  };

  const first = window.setTimeout(() => void check(), 5000);
  const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
  const stopResume = onResume(() => {
    if (available && !hasUnsavedWork(window.location.hash)) reload();
    else void check();
  }, 60_000);

  return {
    stop() {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      stopResume();
    },
  };
}
