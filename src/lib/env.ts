export interface AppEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export type EnvProblem =
  | { kind: 'missing'; name: string }
  | { kind: 'invalidUrl'; name: string }
  | { kind: 'secretKey'; name: string };

export type EnvResult = { ok: true; env: AppEnv } | { ok: false; problems: EnvProblem[] };

const URL_NAME = 'VITE_SUPABASE_URL';
const KEY_NAME = 'VITE_SUPABASE_ANON_KEY';

/** Detects keys that must never be shipped to a browser. */
export function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  // Legacy JWT keys: inspect the role claim of the payload.
  const parts = key.split('.');
  if (parts.length === 3 && parts[1]) {
    try {
      const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
      const payload = JSON.parse(json) as { role?: unknown };
      return payload.role === 'service_role';
    } catch {
      return false;
    }
  }
  return false;
}

/** Validates the raw Vite env. Pure, so it can be unit-tested. */
export function readEnv(raw: Record<string, unknown>): EnvResult {
  const problems: EnvProblem[] = [];
  const url = typeof raw[URL_NAME] === 'string' ? raw[URL_NAME].trim() : '';
  const key = typeof raw[KEY_NAME] === 'string' ? raw[KEY_NAME].trim() : '';

  if (!url) {
    problems.push({ kind: 'missing', name: URL_NAME });
  } else {
    let valid = false;
    try {
      const parsed = new URL(url);
      valid = parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    } catch {
      valid = false;
    }
    if (!valid) problems.push({ kind: 'invalidUrl', name: URL_NAME });
  }

  if (!key) {
    problems.push({ kind: 'missing', name: KEY_NAME });
  } else if (isSecretKey(key)) {
    problems.push({ kind: 'secretKey', name: KEY_NAME });
  }

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, env: { supabaseUrl: url.replace(/\/+$/, ''), supabaseAnonKey: key } };
}
