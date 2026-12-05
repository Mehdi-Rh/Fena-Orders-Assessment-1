// Paste into tailwind.config.js -> theme.extend
module.exports = {
  colors: {
    navy: { 900: '#13273F' },
    mint: { 500: '#2CD19E', 800: '#0A6447' },
    surface: '#F6F7F5', line: { DEFAULT: '#E3E7E2', strong: '#CDD3CC' },
    slate: { 600: '#5B6470' },
    status: {
      amber: { bg: '#FFF3D6', fg: '#7A4A00' }, blue: { bg: '#E6EEFA', fg: '#1D4A85' },
      green: { bg: '#DDF7EE', fg: '#0A6447' }, red: { bg: '#FDE8E6', fg: '#A8221A' },
      grey: { bg: '#EDEFEC', fg: '#454D57' },
    },
  },
  fontFamily: { sans: ['Montserrat', 'system-ui', 'sans-serif'] },
  borderRadius: { sm: '8px', input: '12px', card: '20px', pill: '999px' },
  boxShadow: { overlay: '0 12px 32px rgba(19,39,63,.12)', focus: '0 0 0 4px rgba(44,209,158,.2)' },
  letterSpacing: { eyebrow: '2px' },
  minHeight: { control: '48px' },
};
