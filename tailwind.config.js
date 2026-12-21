/** Identidad visual: marfil cálido + azul petróleo + verde salvia. Texto grande y alto contraste (pensado para todas las edades). */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F6F2E9',      // fondo marfil
        surface: '#FFFEFA',    // superficies y papel del comprobante
        ink: '#1E2B2C',        // texto principal (≈13:1 sobre paper)
        muted: '#4B5655',      // gris cálido para texto secundario (≈6.7:1 sobre paper)
        line: '#D9D2C1',       // bordes suaves
        petrol: { DEFAULT: '#1B5A62', dark: '#123F45', soft: '#E1ECEA' },
        sage: { DEFAULT: '#7C9885', deep: '#3F5E4B', soft: '#E6EDE4' },
        alert: '#9C2F24',
        ochre: { DEFAULT: '#7A5A14', soft: '#F4ECD4', line: '#DCC58A' }, // avisos y pendientes (cálido, sin salirse de la paleta)
      },
      fontFamily: {
        display: ['"Newsreader"', 'Georgia', 'serif'],
        sans: ['"Atkinson Hyperlegible Next"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: { card: '20px' },
      keyframes: { indeterminate: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(350%)' } } },
      animation: { indeterminate: 'indeterminate 1.2s ease-in-out infinite' },
      boxShadow: { paper: '0 1px 1px rgba(30,43,44,.06), 0 8px 18px -6px rgba(30,43,44,.18)' },
    },
  },
  plugins: [],
};
