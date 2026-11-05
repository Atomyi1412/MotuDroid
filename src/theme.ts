import palettes from '../assets/themes.json';

export type Theme = keyof typeof palettes;
export const themeOptions: { value: Theme; label: string; swatch: string }[] = [
  { value: 'light', label: '明亮', swatch: '#f4f6f9' },
  { value: 'dark', label: '黑暗', swatch: '#1c1e28' },
  { value: 'green', label: '绿色', swatch: '#416c49' },
];
export function applyTheme(theme: Theme) {
  const palette = palettes[theme] || palettes.light;
  for (const [key, value] of Object.entries(palette)) document.documentElement.style.setProperty(`--${key}`, value);
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
}
