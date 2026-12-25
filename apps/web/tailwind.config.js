/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Existing semantic aliases (preserved)
        cream: 'var(--background)',
        sand: 'var(--sidebar)',
        ink: 'var(--foreground)',
        muted: 'var(--muted-foreground)',
        line: 'var(--border)',
        saffron: 'var(--primary)',
        'saffron-dark': 'var(--accent-foreground)',
        'saffron-soft': 'var(--accent)',
        sage: 'var(--safe)',
        'sage-soft': 'var(--safe-soft)',
        amberwarm: 'var(--accent-foreground)',
        'amberwarm-soft': 'var(--accent)',
        // shadcn/ui token compatibility (Saffron Light/Dark)
        background: 'var(--background)',
        foreground: 'var(--foreground)',
        card: {
          DEFAULT: 'var(--card)',
          foreground: 'var(--card-foreground)',
        },
        popover: {
          DEFAULT: 'var(--popover)',
          foreground: 'var(--popover-foreground)',
        },
        primary: {
          DEFAULT: 'var(--primary)',
          foreground: 'var(--primary-foreground)',
        },
        secondary: {
          DEFAULT: 'var(--secondary)',
          foreground: 'var(--secondary-foreground)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          foreground: 'var(--accent-foreground)',
        },
        destructive: {
          DEFAULT: 'var(--destructive)',
          foreground: 'var(--destructive-foreground)',
        },
        'muted-foreground': 'var(--muted-foreground)',
        border: 'var(--border)',
        input: 'var(--input)',
        ring: 'var(--ring)',
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"Anonymous Pro"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        xl: '2px',
        '2xl': '4px',
        lg: '2px',
        md: '2px',
        sm: '0px',
      },
      boxShadow: {
        soft: '0 1px 0 0 rgba(0, 0, 0, 0.04)',
        float: '0 1px 2px 0 rgba(0, 0, 0, 0.06)',
        sm: 'none',
      },
    },
  },
  plugins: [],
};
