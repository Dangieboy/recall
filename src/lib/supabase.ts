import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { readEnv } from './env';

// main.tsx validates the env before this module is loaded, so failing here
// only happens if that check is bypassed.
const result = readEnv(import.meta.env);
if (!result.ok) {
  throw new Error(`Invalid Supabase configuration: ${result.problems.map((p) => p.name).join(', ')}`);
}

export const supabase = createClient<Database>(result.env.supabaseUrl, result.env.supabaseAnonKey, {
  auth: {
    // PKCE puts the magic-link result into `?code=` instead of the URL hash,
    // which keeps it out of HashRouter's way.
    flowType: 'pkce',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
});

/** Where magic links return to: the app root, independent of the current route. */
export function authRedirectUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}
