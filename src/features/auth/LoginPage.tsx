import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { useAuth } from './AuthContext';
import { sendMagicLink, signInWithPassword } from './authApi';
import type { LoginRedirectState } from './RequireAuth';

type Method = 'password' | 'magicLink';

export function LoginPage() {
  const { session, initializing, redirectError, clearRedirectError } = useAuth();
  const location = useLocation();
  const [method, setMethod] = useState<Method>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (initializing) return <FullPageSpinner />;
  if (session) {
    const from = (location.state as LoginRedirectState | null)?.from;
    return <Navigate to={from && from !== '/login' ? from : '/decks'} replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSentTo(null);
    clearRedirectError();
    try {
      if (method === 'password') {
        await signInWithPassword(email, password);
        // Navigation happens via the session change above.
      } else {
        await sendMagicLink(email);
        setSentTo(email.trim());
      }
    } catch (err) {
      setError({ message: toUserMessage(err), detail: errorDetail(err) });
    } finally {
      setSubmitting(false);
    }
  }

  function switchMethod(next: Method) {
    setMethod(next);
    setError(null);
    setSentTo(null);
  }

  const tabClass = (active: boolean) =>
    `flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
      active
        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
    }`;

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src="./favicon.svg" alt="" className="mx-auto mb-3 h-14 w-14" />
          <h1 className="text-2xl font-bold">{t.app.name}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.app.tagline}</p>
        </div>

        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          <h2 className="mb-4 text-lg font-semibold">{t.auth.title}</h2>

          <div role="tablist" className="mb-5 flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              role="tab"
              aria-selected={method === 'password'}
              className={tabClass(method === 'password')}
              onClick={() => switchMethod('password')}
            >
              {t.auth.methodPassword}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === 'magicLink'}
              className={tabClass(method === 'magicLink')}
              onClick={() => switchMethod('magicLink')}
            >
              {t.auth.methodMagicLink}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate={false}>
            {redirectError && <Alert tone="error">{redirectError}</Alert>}
            {error && (
              <Alert tone="error" detail={error.detail}>
                {error.message}
              </Alert>
            )}
            {sentTo && <Alert tone="success">{t.auth.magicLinkSent(sentTo)}</Alert>}

            <Input
              label={t.auth.email}
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              placeholder={t.auth.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            {method === 'password' ? (
              <Input
                label={t.auth.password}
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t.auth.magicLinkHint}</p>
            )}

            <Button type="submit" fullWidth loading={submitting}>
              {submitting
                ? t.auth.submitting
                : method === 'password'
                  ? t.auth.submitPassword
                  : t.auth.submitMagicLink}
            </Button>
          </form>
        </div>

        <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400">{t.auth.noAccountHint}</p>
      </div>
    </main>
  );
}
