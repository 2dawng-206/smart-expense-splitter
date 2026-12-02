import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearSession, refreshSession, warmUpApi } from './api';
import type { User } from './types';

type AuthState = { status: 'loading' } | { status: 'anon' } | { status: 'authed'; user: User };

export interface AuthValue {
  state: AuthState;
  setUser: (user: User) => void;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    void warmUpApi();
    void refreshSession().then((s) => setState(s ? { status: 'authed', user: s.user } : { status: 'anon' }));
  }, []);

  const setUser = useCallback((user: User) => setState({ status: 'authed', user }), []);
  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    clearSession();
    setState({ status: 'anon' });
  }, []);

  const value = useMemo(() => ({ state, setUser, logout }), [state, setUser, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}
