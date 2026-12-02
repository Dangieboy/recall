import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';

export interface AuthState {
  session: Session | null;
  user: User | null;
  /** True until the initial session (incl. magic-link code exchange) is known. */
  initializing: boolean;
  /** Error from a failed magic-link redirect, already user-readable. */
  redirectError: string | null;
  clearRedirectError: () => void;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
