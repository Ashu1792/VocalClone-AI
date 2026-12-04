import { useState, useEffect, useCallback, useRef } from 'react';
import { AuthContext } from './AuthContextObject';
import {
  loginUser,
  logoutUser,
  registerUser,
  refreshAuthToken,
  getMe,
  updateProfile,
  updateUserPreferences,
} from '../api/axiosConfig';

function parseJwtPayload(jwtToken) {
  try {
    if (!jwtToken || typeof jwtToken !== 'string') return null;
    const parts = jwtToken.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('token') || null);
  const [stats, setStats] = useState(null);
  const [preferences, setPreferences] = useState(null);
  const [loading, setLoading] = useState(true);
  const refreshTimerRef = useRef(null);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const clearLocalSession = useCallback(() => {
    clearRefreshTimer();
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
    setToken(null);
    setUser(null);
    setStats(null);
    setPreferences(null);
  }, [clearRefreshTimer]);

  const applyMePayload = useCallback((payload) => {
    if (!payload) return;
    if (payload.user) {
      setUser(payload.user);
      localStorage.setItem('user', JSON.stringify(payload.user));
    }
    if (payload.stats) {
      setStats(payload.stats);
    }
    if (payload.preferences) {
      setPreferences(payload.preferences);
      window.dispatchEvent(
        new CustomEvent('auth:preferences-loaded', { detail: payload.preferences })
      );
    }
  }, []);

  const syncSessionTokens = useCallback(({ token: newToken, refreshToken, user: updatedUser }) => {
    if (newToken) {
      localStorage.setItem('token', newToken);
      setToken(newToken);
    }
    if (refreshToken) {
      localStorage.setItem('refreshToken', refreshToken);
    }
    if (updatedUser) {
      localStorage.setItem('user', JSON.stringify(updatedUser));
      setUser(updatedUser);
    }
  }, []);

  // Schedule silent background refresh 90 seconds before JWT access token expires
  useEffect(() => {
    clearRefreshTimer();
    if (!token) return undefined;

    const payload = parseJwtPayload(token);
    if (!payload?.exp) return undefined;

    const msUntilRefresh = payload.exp * 1000 - Date.now() - 90_000;
    const delay = Math.max(5_000, msUntilRefresh);

    refreshTimerRef.current = setTimeout(async () => {
      const storedRefresh = localStorage.getItem('refreshToken');
      if (!storedRefresh) return;
      try {
        const res = await refreshAuthToken(storedRefresh);
        syncSessionTokens(res.data);
      } catch {
        // 401 interceptor will handle expiration on next protected call
      }
    }, delay);

    return () => clearRefreshTimer();
  }, [token, clearRefreshTimer, syncSessionTokens]);

  // Sync session on mount & listen for refresh / expiration / focus events
  useEffect(() => {
    const initAuth = async () => {
      const storedToken = localStorage.getItem('token');
      const storedRefresh = localStorage.getItem('refreshToken');

      if (storedToken || storedRefresh) {
        try {
          const payload = parseJwtPayload(storedToken);
          const isExpired = !payload?.exp || payload.exp * 1000 <= Date.now() + 15_000;

          if ((!storedToken || isExpired) && storedRefresh) {
            const refRes = await refreshAuthToken(storedRefresh);
            syncSessionTokens(refRes.data);
          } else if (!payload && !storedRefresh) {
            throw new Error('Malformed token');
          }

          const res = await getMe();
          applyMePayload(res.data);
          setToken(localStorage.getItem('token'));
        } catch (err) {
          console.warn('Session expired or invalid:', err);
          clearLocalSession();
        }
      }
      setLoading(false);
    };

    const handleSessionExpired = () => {
      clearLocalSession();
    };

    const handleTokenRefreshed = (event) => {
      if (event.detail) {
        syncSessionTokens(event.detail);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && localStorage.getItem('token')) {
        const payload = parseJwtPayload(localStorage.getItem('token'));
        if (payload?.exp && payload.exp * 1000 <= Date.now() + 60_000) {
          const storedRefresh = localStorage.getItem('refreshToken');
          if (storedRefresh) {
            refreshAuthToken(storedRefresh)
              .then((res) => syncSessionTokens(res.data))
              .catch(() => clearLocalSession());
          }
        }
      }
    };

    window.addEventListener('auth:session-expired', handleSessionExpired);
    window.addEventListener('auth:token-refreshed', handleTokenRefreshed);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    initAuth();

    return () => {
      window.removeEventListener('auth:session-expired', handleSessionExpired);
      window.removeEventListener('auth:token-refreshed', handleTokenRefreshed);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [clearLocalSession, syncSessionTokens, applyMePayload]);

  const login = async (email, password) => {
    const res = await loginUser({ email, password });
    const { token: newToken, refreshToken, user: newUser } = res.data;
    syncSessionTokens({ token: newToken, refreshToken, user: newUser });

    try {
      const meRes = await getMe();
      applyMePayload(meRes.data);
    } catch {
      // ignore background stats fetch error
    }

    return res.data;
  };

  const register = async (name, email, password, organization = 'GLA University') => {
    await registerUser({ name, email, password, organization });
    return login(email, password);
  };

  const logout = async () => {
    try {
      if (localStorage.getItem('token')) {
        await logoutUser();
      }
    } catch {
      // best-effort backend session revocation
    } finally {
      clearLocalSession();
    }
  };

  const refreshUser = useCallback(async () => {
    try {
      const res = await getMe();
      applyMePayload(res.data);
    } catch (err) {
      console.error('Failed to refresh user', err);
    }
  }, [applyMePayload]);

  const savePreferences = useCallback(async (patch) => {
    try {
      const res = await updateUserPreferences(patch);
      setPreferences(res.data);
      return res.data;
    } catch {
      return null;
    }
  }, []);

  const updateUserProfile = async ({ name, organization }) => {
    const res = await updateProfile({ name, organization });
    const updated = res.data.user || { ...user, name, organization };
    setUser(updated);
    localStorage.setItem('user', JSON.stringify(updated));
    return updated;
  };

  const updateUserName = async (newName) => {
    return updateUserProfile({ name: newName, organization: user?.organization });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        stats,
        preferences,
        loading,
        isAuthenticated: !!token,
        isAdmin: user?.role === 'admin',
        login,
        register,
        logout,
        refreshUser,
        savePreferences,
        syncSessionTokens,
        updateUserProfile,
        updateUserName,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
