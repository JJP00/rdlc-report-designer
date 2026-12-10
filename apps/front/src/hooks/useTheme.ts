import { useCallback, useRef, useState } from 'react';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'rdlc-designer-theme';

function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function resolveTheme(stored: string | null, system: Theme): Theme {
  if (stored === 'dark' || stored === 'light') return stored;
  return system;
}

function readStoredTheme(): Theme {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {}
  return resolveTheme(stored, systemTheme());
}

function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(() => {
    const initial = readStoredTheme();
    applyTheme(initial);
    return initial;
  });

  const themeRef = useRef(theme);

  const toggleTheme = useCallback((): void => {
    const next: Theme = themeRef.current === 'dark' ? 'light' : 'dark';
    themeRef.current = next;
    applyTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {}
    setTheme(next);
  }, []);

  return { theme, toggleTheme };
}
