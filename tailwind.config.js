/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"SF Pro Display"', '"Helvetica Neue"', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        ios: {
          bg: '#f2f2f7',
          card: '#ffffff',
          sep: '#e5e5ea',
          gray: '#8e8e93',
          gray2: '#aeaeb2',
          gray3: '#c7c7cc',
          gray5: '#e5e5ea',
          gray6: '#f2f2f7',
          label: '#1c1c1e',
          blue: '#007aff',
          green: '#34c759',
          orange: '#ff9500',
          red: '#ff3b30',
          teal: '#30b0c7',
          indigo: '#5856d6',
          purple: '#af52de',
          pink: '#ff2d55',
          yellow: '#ffcc00',
        },
      },
      borderRadius: { xl2: '1.25rem' },
      boxShadow: {
        card: '0 1px 2px rgba(0,0,0,0.04), 0 1px 1px rgba(0,0,0,0.02)',
        sheet: '0 10px 40px rgba(0,0,0,0.18)',
      },
    },
  },
  plugins: [],
};
