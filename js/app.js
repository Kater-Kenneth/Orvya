// Global initialisation shared by every page.
import { initThemeToggle } from './theme.js';
import { initTabs, initDropdown } from './ui.js';
import { mountShell } from './navigation.js';
import { initAuth } from './auth.js';
import { toast } from './ui.js';

export function initApp(root = document) {
  mountShell();
  initAuth();   // restores the session and tells the header (non-blocking)
  const q = new URLSearchParams(location.search);
  if (q.get('welcome') === '1') { toast('Welcome to Orvya! Your email is confirmed.', 'success'); q.delete('welcome'); history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash); }
  initThemeToggle(root.querySelector('[data-theme-toggle]'));
  root.querySelectorAll('.tabs').forEach(initTabs);
  root.querySelectorAll('.dropdown').forEach(initDropdown);
}
document.addEventListener('DOMContentLoaded', () => initApp());
