import { describe, expect, it } from 'vitest';
import { cleanAuthParams, isAuthHash, parseAuthRedirectError } from './authRedirect';

describe('isAuthHash', () => {
  it('distinguishes routes from auth fragments', () => {
    expect(isAuthHash('#/decks')).toBe(false);
    expect(isAuthHash('')).toBe(false);
    expect(isAuthHash('#error=access_denied&error_code=otp_expired')).toBe(true);
    expect(isAuthHash('#access_token=abc&refresh_token=def')).toBe(true);
  });
});

describe('parseAuthRedirectError', () => {
  it('reads errors from the hash', () => {
    const err = parseAuthRedirectError(
      '',
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    );
    expect(err).toEqual({ code: 'otp_expired', description: 'Email link is invalid or has expired' });
  });

  it('reads errors from the query string', () => {
    expect(parseAuthRedirectError('?error=server_error&error_description=boom', '#/')).toEqual({
      code: 'server_error',
      description: 'boom',
    });
  });

  it('returns null for normal URLs and successful PKCE redirects', () => {
    expect(parseAuthRedirectError('', '#/decks')).toBeNull();
    expect(parseAuthRedirectError('?code=123', '')).toBeNull();
  });
});

describe('cleanAuthParams', () => {
  it('removes the PKCE code but keeps the route', () => {
    expect(cleanAuthParams('https://x.github.io/recall/?code=abc#/study')).toBe('https://x.github.io/recall/#/study');
  });

  it('replaces an auth error hash with the login route', () => {
    expect(cleanAuthParams('http://localhost:5173/#error=access_denied&error_code=otp_expired')).toBe(
      'http://localhost:5173/#/login',
    );
  });

  it('leaves clean URLs untouched', () => {
    const url = 'http://localhost:5173/#/decks';
    expect(cleanAuthParams(url)).toBe(url);
  });
});
