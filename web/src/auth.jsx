import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { TOKEN_KEY, api } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) { setReady(true); return; }
    api('/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => localStorage.removeItem(TOKEN_KEY))
      .finally(() => setReady(true));
  }, []);

  const signIn = useCallback(async (path, body) => {
    const d = await api(path, { method: 'POST', body });
    localStorage.setItem(TOKEN_KEY, d.token);
    setUser(d.user);
    return d.user;
  }, []);

  const value = {
    user,
    ready,
    login: (email, password) => signIn('/auth/login', { email, password }),
    register: (data) => signIn('/auth/register', data),
    logout: async () => {
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      localStorage.removeItem(TOKEN_KEY);
      setUser(null);
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
