/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'var(--bg-page)', foreground: 'var(--text-primary)',
        card: { DEFAULT: 'var(--bg-card)', foreground: 'var(--text-primary)' },
        primary: { DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)', foreground: 'var(--on-accent)' },
        secondary: { DEFAULT: 'var(--bg-elevated)', foreground: 'var(--text-primary)' },
        muted: { DEFAULT: 'var(--bg-elevated)', foreground: 'var(--text-tertiary)' },
        accent: { DEFAULT: 'var(--bg-hover)', foreground: 'var(--text-primary)' },
        destructive: { DEFAULT: 'var(--offline)', foreground: 'var(--bg-page)' },
        border: 'var(--border-subtle)', input: 'var(--border-subtle)', ring: 'var(--accent)',
      },
      borderRadius: { sm: 'var(--radius-sm)', md: 'var(--radius-md)', lg: 'var(--radius-lg)', xl: 'var(--radius-lg)' },
      fontFamily: { sans: ['var(--font-sans)'], mono: ['var(--font-mono)'] },
    },
  },
  plugins: [],
};
