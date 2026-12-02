import { afterEach, describe, expect, it, vi } from 'vitest';
import { de } from '../i18n/de';
import { errorDetail, toUserMessage } from './errors';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('toUserMessage', () => {
  it('maps Supabase auth error codes', () => {
    expect(toUserMessage({ name: 'AuthApiError', code: 'invalid_credentials', message: 'x' })).toBe(
      de.errors.invalidCredentials,
    );
    expect(toUserMessage({ code: 'over_email_send_rate_limit' })).toBe(de.errors.emailRateLimited);
    expect(toUserMessage({ code: 'otp_expired' })).toBe(de.errors.linkExpired);
  });

  it('maps Postgres / PostgREST codes', () => {
    expect(toUserMessage({ code: '42501', message: 'new row violates row-level security policy' })).toBe(
      de.errors.permissionDenied,
    );
    expect(toUserMessage({ code: '23505' })).toBe(de.errors.duplicate);
    expect(toUserMessage({ code: 'PGRST301' })).toBe(de.errors.sessionExpired);
  });

  it('recognises network failures', () => {
    expect(toUserMessage(new TypeError('Failed to fetch'))).toBe(de.errors.network);
    expect(toUserMessage({ name: 'AuthRetryableFetchError', message: '' })).toBe(de.errors.network);
  });

  it('reports offline state as a network problem', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(toUserMessage({ code: '23505' })).toBe(de.errors.network);
  });

  it('falls back to message matching for code-less errors', () => {
    expect(toUserMessage(new Error('Invalid login credentials'))).toBe(de.errors.invalidCredentials);
    expect(toUserMessage(new Error('Signups not allowed for otp'))).toBe(de.errors.userNotFound);
    expect(toUserMessage({ status: 429 })).toBe(de.errors.rateLimited);
  });

  it('never returns an empty message', () => {
    for (const input of [null, undefined, 42, 'boom', {}, new Error('')]) {
      expect(toUserMessage(input)).toBe(de.errors.generic);
    }
  });
});

describe('errorDetail', () => {
  it('combines code and message', () => {
    expect(errorDetail({ code: '23505', message: 'duplicate key' })).toBe('23505: duplicate key');
  });

  it('handles strings and unknown values', () => {
    expect(errorDetail('oops')).toBe('oops');
    expect(errorDetail(null)).toBeUndefined();
  });
});
