import { t } from '../i18n';

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  statusCode?: unknown;
  message?: unknown;
}

function asErrorLike(err: unknown): ErrorLike {
  return typeof err === 'object' && err !== null ? (err as ErrorLike) : {};
}

const AUTH_CODE_MESSAGES: Record<string, string> = {
  invalid_credentials: t.errors.invalidCredentials,
  email_not_confirmed: t.errors.emailNotConfirmed,
  over_request_rate_limit: t.errors.rateLimited,
  over_email_send_rate_limit: t.errors.emailRateLimited,
  otp_expired: t.errors.linkExpired,
  flow_state_expired: t.errors.linkExpired,
  flow_state_not_found: t.errors.linkExpired,
  bad_code_verifier: t.errors.pkceMissing,
  user_not_found: t.errors.userNotFound,
  signup_disabled: t.errors.signupDisabled,
  otp_disabled: t.errors.signupDisabled,
  session_expired: t.errors.sessionExpired,
  session_not_found: t.errors.sessionExpired,
  refresh_token_not_found: t.errors.sessionExpired,
};

const POSTGRES_CODE_MESSAGES: Record<string, string> = {
  '42501': t.errors.permissionDenied, // insufficient privilege / RLS violation
  '23505': t.errors.duplicate, // unique violation
  P0002: t.errors.notFound, // no_data_found (raised by our functions)
  PGRST116: t.errors.notFound, // .single() returned no rows
  PGRST301: t.errors.sessionExpired, // JWT expired
  PGRST303: t.errors.sessionExpired,
  PGRST202: t.errors.missingFunction, // RPC not found: schema.sql not re-run
  '42883': t.errors.missingFunction, // undefined function
};

/**
 * Translates any error (Supabase Auth, PostgREST, Storage, fetch) into a
 * message a user can understand. Never returns an empty string.
 */
export function toUserMessage(err: unknown): string {
  const e = asErrorLike(err);
  const code = typeof e.code === 'string' ? e.code : undefined;
  const name = typeof e.name === 'string' ? e.name : '';
  const message = typeof e.message === 'string' ? e.message : '';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return t.errors.network;

  if (code && AUTH_CODE_MESSAGES[code]) return AUTH_CODE_MESSAGES[code];
  if (code && POSTGRES_CODE_MESSAGES[code]) return POSTGRES_CODE_MESSAGES[code];

  if (
    name === 'AuthRetryableFetchError' ||
    (name === 'TypeError' && /fetch|network|load failed/i.test(message)) ||
    /failed to fetch|networkerror/i.test(message)
  ) {
    return t.errors.network;
  }

  // Older GoTrue versions don't send codes for these.
  if (/invalid login credentials/i.test(message)) return t.errors.invalidCredentials;
  if (/signups? not allowed/i.test(message)) return t.errors.userNotFound;
  if (/code verifier/i.test(message)) return t.errors.pkceMissing;
  if (e.status === 429) return t.errors.rateLimited;
  if (e.status === 413 || e.statusCode === '413' || /payload too large|exceeded the maximum allowed size/i.test(message)) {
    return t.errors.tooLarge;
  }

  return t.errors.generic;
}

/** True for failures that may succeed later (offline, server hiccup, expired token). */
export function isRetryableError(err: unknown): boolean {
  const e = asErrorLike(err);
  const name = typeof e.name === 'string' ? e.name : '';
  const message = typeof e.message === 'string' ? e.message : '';
  const code = typeof e.code === 'string' ? e.code : '';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (name === 'AuthRetryableFetchError') return true;
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) return true;
  if (typeof e.status === 'number' && (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500)) {
    return true;
  }
  return code === 'PGRST301' || code === 'PGRST303';
}

/** Technical detail for an optional "Details" disclosure in the UI. */
export function errorDetail(err: unknown): string | undefined {
  const e = asErrorLike(err);
  const parts = [e.code, e.message].filter((p): p is string => typeof p === 'string' && p.length > 0);
  if (parts.length > 0) return parts.join(': ');
  return typeof err === 'string' ? err : undefined;
}
