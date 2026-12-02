/**
 * "The app is back": the tab/installed app became visible again, the window
 * regained focus, or the device came back online. On phones an installed web
 * app stays in memory for hours, so this is when data from other devices and
 * new app versions get picked up.
 */

type Listener = () => void;

const listeners = new Set<Listener>();
let installed = false;

function emit() {
  for (const l of [...listeners]) l();
}

function install() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') emit();
  });
  window.addEventListener('focus', emit);
  window.addEventListener('online', emit);
}

/**
 * Calls `listener` whenever the app resumes, at most once per `minIntervalMs`
 * (counted from subscribing or the last call). Returns an unsubscribe function.
 */
export function onResume(listener: () => void, minIntervalMs = 30_000, now: () => number = Date.now): () => void {
  install();
  let last = now();
  const wrapped = () => {
    const t = now();
    if (t - last < minIntervalMs) return;
    last = t;
    listener();
  };
  listeners.add(wrapped);
  return () => listeners.delete(wrapped);
}

/** For tests: trigger a resume. */
export function emitResumeForTest(): void {
  emit();
}
