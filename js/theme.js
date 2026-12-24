const KEY = 'orvya-theme';
export const getTheme = () => document.documentElement.getAttribute('data-theme') || 'dark';
export function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem(KEY, theme); } catch { /* storage unavailable: theme still applies for this visit */ }
}
export function initThemeToggle(button) {
  if (!button) return;
  const sync = () => { const dark = getTheme() === 'dark'; button.setAttribute('aria-pressed', String(!dark)); button.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme'); };
  button.addEventListener('click', () => { setTheme(getTheme() === 'dark' ? 'light' : 'dark'); sync(); });
  sync();
}
