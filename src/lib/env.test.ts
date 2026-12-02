import { describe, expect, it } from 'vitest';
import { isSecretKey, readEnv } from './env';

function fakeJwt(payload: object): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`;
}

describe('readEnv', () => {
  it('accepts a valid URL and publishable key', () => {
    const result = readEnv({
      VITE_SUPABASE_URL: 'https://abcd.supabase.co/',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_abc',
    });
    expect(result).toEqual({
      ok: true,
      env: { supabaseUrl: 'https://abcd.supabase.co', supabaseAnonKey: 'sb_publishable_abc' },
    });
  });

  it('reports all missing variables', () => {
    const result = readEnv({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems).toEqual([
        { kind: 'missing', name: 'VITE_SUPABASE_URL' },
        { kind: 'missing', name: 'VITE_SUPABASE_ANON_KEY' },
      ]);
    }
  });

  it('treats whitespace-only values as missing', () => {
    const result = readEnv({ VITE_SUPABASE_URL: '  ', VITE_SUPABASE_ANON_KEY: 'sb_publishable_x' });
    expect(result.ok).toBe(false);
  });

  it('rejects non-https URLs except localhost', () => {
    expect(readEnv({ VITE_SUPABASE_URL: 'http://abcd.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' }).ok).toBe(false);
    expect(readEnv({ VITE_SUPABASE_URL: 'not a url', VITE_SUPABASE_ANON_KEY: 'k' }).ok).toBe(false);
    expect(readEnv({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_ANON_KEY: 'k' }).ok).toBe(true);
  });

  it('refuses secret keys', () => {
    const result = readEnv({ VITE_SUPABASE_URL: 'https://a.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_secret_xyz' });
    expect(result).toEqual({ ok: false, problems: [{ kind: 'secretKey', name: 'VITE_SUPABASE_ANON_KEY' }] });
  });
});

describe('isSecretKey', () => {
  it('detects new-style secret keys', () => {
    expect(isSecretKey('sb_secret_abc')).toBe(true);
    expect(isSecretKey('sb_publishable_abc')).toBe(false);
  });

  it('detects legacy service_role JWTs but allows anon JWTs', () => {
    expect(isSecretKey(fakeJwt({ role: 'service_role' }))).toBe(true);
    expect(isSecretKey(fakeJwt({ role: 'anon' }))).toBe(false);
  });

  it('does not throw on malformed JWT-like strings', () => {
    expect(isSecretKey('a.%%%.c')).toBe(false);
  });
});
