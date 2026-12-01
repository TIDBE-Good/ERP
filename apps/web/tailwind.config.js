/** @type {import('tailwindcss').Config} */

// Theme-aware colours: each step reads a CSS variable (see src/index.css), so light/dark switch
// instantly by toggling the `dark` class on <html>, with no per-component dark: variants.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const steps = (family, list) => Object.fromEntries(list.map((s) => [s, v(`${family}-${s}`)]));
const ALL = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', '"Noto Sans"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'] },
      colors: {
        // Card and panel background (white in light mode, navy in dark mode)
        surface: v('surface'),
        // Neutral scale, inverted in dark mode
        slate: steps('slate', ALL),
        // Fixed dark palette for surfaces that are dark in both themes (POS header, shop-floor kiosk, overlays)
        ink: { 300: '#cbd5e1', 400: '#94a3b8', 700: '#334155', 800: '#1e293b', 900: '#0f172a', 950: '#020617' },
        // Brand and status colours: pale tints (50–200) become dark tints; solid steps stay for buttons
        brand: { ...steps('brand', [50, 100, 200]), 300: '#a5b4fc', 400: '#818cf8', 500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#3730a3', 900: '#312e81' },
        emerald: { ...steps('emerald', [50, 100, 200]), 300: '#6ee7b7', 400: '#34d399', 500: '#10b981', 600: '#059669', 700: '#047857', 800: '#065f46', 900: '#064e3b' },
        amber: { ...steps('amber', [50, 100, 200]), 300: '#fcd34d', 400: '#fbbf24', 500: '#f59e0b', 600: '#d97706', 700: '#b45309', 800: '#92400e', 900: '#78350f' },
        red: { ...steps('red', [50, 100, 200]), 300: '#fca5a5', 400: '#f87171', 500: '#ef4444', 600: '#dc2626', 700: '#b91c1c', 800: '#991b1b', 900: '#7f1d1d' },
        sky: { ...steps('sky', [50, 100, 200]), 300: '#7dd3fc', 400: '#38bdf8', 500: '#0ea5e9', 600: '#0284c7', 700: '#0369a1', 800: '#075985', 900: '#0c4a6e' },
      },
      borderRadius: { DEFAULT: '8px' },
    },
  },
  plugins: [],
};
