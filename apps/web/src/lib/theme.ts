import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'erp-theme';
const listeners = new Set<() => void>();

/** Saved choice, else the operating system's preference. */
export function getTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function apply(t: Theme) {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  root.classList.toggle('dark', t === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0b1120' : '#312e81');
  // Re-enable transitions after the new colours have painted.
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
}

export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t);
  apply(t);
  listeners.forEach((l) => l());
}

export const toggleTheme = () => setTheme(getTheme() === 'dark' ? 'light' : 'dark');

if (typeof window !== 'undefined') {
  // Follow the OS setting live until the user picks a theme themselves.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!localStorage.getItem(KEY)) { apply(getTheme()); listeners.forEach((l) => l()); }
  });
  // Keep other open tabs in step.
  window.addEventListener('storage', (e) => { if (e.key === KEY) { apply(getTheme()); listeners.forEach((l) => l()); } });
}

export function useTheme(): Theme {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, getTheme, () => 'light');
}
