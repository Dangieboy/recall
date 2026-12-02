// Dark mode is class-based (see index.css). The preference is per device and
// lives in localStorage so it applies before anything is loaded.

export type ThemePref = 'system' | 'light' | 'dark';

const KEY = 'recall.theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function apply(): void {
  const pref = getThemePref();
  const dark = pref === 'dark' || (pref === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#020617' : '#4f46e5');
}

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    // Storage unavailable (private mode): still apply for this page view.
  }
  apply();
}

export function initTheme(): void {
  apply();
  media().addEventListener('change', apply);
}
