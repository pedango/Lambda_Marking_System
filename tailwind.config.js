/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{html,js,svelte,ts}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Vibey, creative color palette
        cream: '#FDF6E3',
        sage: '#87A96B',
        lavender: '#C4A5E7',
        peach: '#FFB5A7',
        mint: '#A8E6CF',
        slate: '#64748B',
        charcoal: '#374151',
        // Tool colors for drawing
        pencil: '#2D3748',
        eraser: '#F7FAFC',
        // Brand color system
        'primary-dark': '#1E3A8A',
        primary: '#2563EB',
        'primary-light': '#DBEAFE',
        success: '#16A34A',
        'success-light': '#DCFCE7',
        error: '#DC2626',
        'error-light': '#FEE2E2',
        background: '#F9FAFB',
        'card-bg': '#FFFFFF',
        'brand-border': '#E5E7EB',
        'text-dark': '#111827',
        'text-light': '#6B7280',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      animation: {
        'fade-in': 'fadeIn 0.3s ease-in-out',
        'slide-up': 'slideUp 0.3s ease-out',
        'bounce-soft': 'bounceSoft 0.5s ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        bounceSoft: {
          '0%, 20%, 53%, 80%, 100%': { transform: 'translateY(0)' },
          '40%, 43%': { transform: 'translateY(-5px)' },
          '70%': { transform: 'translateY(-2px)' },
        },
      },
    },
  },
  plugins: [require('@tailwindcss/typography')],
}
