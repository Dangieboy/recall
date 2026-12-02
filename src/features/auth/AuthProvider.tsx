import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { cleanAuthParams, parseAuthRedirectError } from '../../lib/authRedirect';
import { toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { AuthContext, type AuthState } from './AuthContext';

/** Captured once at startup, before supabase-js or the router touch the URL. */
function readInitialRedirect() {
  const { search, hash } = window.location;
  const error = parseAuthRedirectError(search, hash);
  const hadCode = new URLSearchParams(search).has('code');
  return { error, hadCode };
}

const initialRedirect = readInitialRedirect();

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [redirectError, setRedirectError] = useState<string | null>(() => {
    const err = initialRedirect.error;
    if (!err) return null;
    return toUserMessage({ code: err.code, message: err.description });
  });

  useEffect(() => {
    let active = true;

    // getSession() waits for supabase-js to exchange a `?code=` from a magic link.
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        setSession(data.session);
        if (error) {
          setRedirectError(toUserMessage(error));
        } else if (initialRedirect.hadCode && !data.session) {
          setRedirectError(`${t.auth.redirectFailed} ${t.errors.pkceMissing}`);
        }
      })
      .catch((err: unknown) => {
        if (active) setRedirectError(toUserMessage(err));
      })
      .finally(() => {
        if (!active) return;
        setInitializing(false);
        // Strip ?code=/#error=... so a reload doesn't retry and routes stay clean.
        const cleaned = cleanAuthParams(window.location.href);
        if (cleaned !== window.location.href) window.history.replaceState(null, '', cleaned);
      });

    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (active) setSession(newSession);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      initializing,
      redirectError,
      clearRedirectError: () => setRedirectError(null),
    }),
    [session, initializing, redirectError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
