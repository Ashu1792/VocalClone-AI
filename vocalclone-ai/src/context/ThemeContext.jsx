import { useState, useEffect, useCallback } from 'react';
import { ThemeContext } from './ThemeContextObject';
import { updateUserPreferences } from '../api/axiosConfig';

const THEME_STORAGE_KEY = 'vocalclone-theme';

function getSystemDark() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light' || saved === 'system') {
        return saved;
      }
      return 'light';
    } catch {
      return 'light';
    }
  });

  const [systemPrefersDark, setSystemPrefersDark] = useState(getSystemDark);

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e) => setSystemPrefersDark(e.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const resolvedTheme = theme === 'system' ? (systemPrefersDark ? 'dark' : 'light') : theme;
  const isDark = resolvedTheme === 'dark';

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme, isDark]);

  useEffect(() => {
    const handlePrefsLoaded = (event) => {
      const dbTheme = event.detail?.theme;
      if (dbTheme === 'light' || dbTheme === 'dark' || dbTheme === 'system') {
        setThemeState(dbTheme);
      }
    };
    window.addEventListener('auth:preferences-loaded', handlePrefsLoaded);
    return () => window.removeEventListener('auth:preferences-loaded', handlePrefsLoaded);
  }, []);

  const setTheme = useCallback((nextTheme) => {
    const normalized =
      nextTheme === 'dark' || nextTheme === 'system' ? nextTheme : 'light';
    setThemeState(normalized);
    if (localStorage.getItem('token')) {
      updateUserPreferences({ theme: normalized }).catch(() => {});
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const currentlyDark =
        prev === 'dark' || (prev === 'system' && getSystemDark());
      const next = currentlyDark ? 'light' : 'dark';
      if (localStorage.getItem('token')) {
        updateUserPreferences({ theme: next }).catch(() => {});
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        isDark,
        setTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}
