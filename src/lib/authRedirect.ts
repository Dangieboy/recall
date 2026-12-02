/**
 * Supabase appends auth results to the redirect URL. With PKCE the success
 * case is `?code=...` (query string, harmless for HashRouter). Errors however
 * may arrive in the hash (`#error=...&error_code=...`), which HashRouter would
 * treat as a route. These helpers detect and strip such fragments.
 */

export interface AuthRedirectError {
  code: string | undefined;
  description: string | undefined;
}

const AUTH_HASH_KEYS = ['error', 'error_code', 'error_description', 'access_token', 'refresh_token'];

/** True if the hash looks like auth params rather than a route like `#/decks`. */
export function isAuthHash(hash: string): boolean {
  const raw = hash.replace(/^#/, '');
  if (raw.startsWith('/')) return false;
  const params = new URLSearchParams(raw);
  return AUTH_HASH_KEYS.some((k) => params.has(k));
}

/** Reads an auth error from the query string or hash, if present. */
export function parseAuthRedirectError(search: string, hash: string): AuthRedirectError | null {
  const sources = [new URLSearchParams(search.replace(/^\?/, ''))];
  if (isAuthHash(hash)) sources.push(new URLSearchParams(hash.replace(/^#/, '')));
  for (const params of sources) {
    if (params.has('error') || params.has('error_code')) {
      return {
        code: params.get('error_code') ?? params.get('error') ?? undefined,
        description: params.get('error_description') ?? undefined,
      };
    }
  }
  return null;
}

/** Removes auth params (code, error, ...) from a URL, keeping the hash route. */
export function cleanAuthParams(url: string): string {
  const u = new URL(url);
  for (const key of ['code', ...AUTH_HASH_KEYS]) u.searchParams.delete(key);
  if (isAuthHash(u.hash)) u.hash = '#/login';
  return u.toString();
}
