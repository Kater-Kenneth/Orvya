// Reusable, safe UI helpers. All user content goes in via textContent / text nodes, never innerHTML.
import { isSafeUrl } from './validation.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3', menu: 'M4 6h16M4 12h16M4 18h16', close: 'M6 6l12 12M18 6L6 18',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0', check: 'M5 12l5 5L20 7',
  alert: 'M12 8v5M12 16.5v.5M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z', more: 'M5 12h.01M12 12h.01M19 12h.01',
  home: 'M3 11l9-8 9 8M5 10v10h14V10', community: 'M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  chat: 'M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 21l1.9-5.3A8.5 8.5 0 1 1 21 11.5z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  plus: 'M12 5v14M5 12h14',
  briefcase: 'M4 7h16v13H4zM9 7V4h6v3M4 13h16', store: 'M3 9l1.5-5h15L21 9M3 9h18M3 9v11h18V9M9 20v-6h6v6',
  campus: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2.5 9 2.5 12 0v-5', bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z',
  bookmark: 'M6 3h12v18l-6-4-6 4z', comment: 'M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z', share: 'M4 12v7h16v-7M12 3v12M7 8l5-5 5 5',
  heart: 'M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z', user: 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01', send: 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z',
  pin: 'M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  politics: 'M4 10h16M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18M12 3l8 4H4z',
};
export function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', ICONS[name] || ''); svg.append(p); return svg;
}

/** el('button', {class:'btn', onClick: fn}, 'Label', childNode) */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if ((k === 'href' || k === 'src') && !isSafeUrl(v)) continue; // blocks javascript: and similar
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) { if (c != null && c !== false) node.append(c instanceof Node ? c : document.createTextNode(String(c))); }
  return node;
}

/* ---------- Toasts ---------- */
let region;
export function toast(message, type = 'info', { duration = 5000 } = {}) {
  if (!region) { region = el('div', { class: 'toast-region', role: 'region', 'aria-label': 'Notifications' }); document.body.append(region); }
  const t = el('div', { class: `toast toast--${type}`, role: type === 'error' ? 'alert' : 'status' },
    el('span', { class: 'toast__msg' }, message),
    el('button', { class: 'toast__close', type: 'button', 'aria-label': 'Dismiss message', onClick: () => t.remove() }, icon('close')));
  region.append(t);
  if (duration > 0) setTimeout(() => t.remove(), duration);
  return t;
}

/* ---------- Modals (native <dialog>: focus trap, Esc to close, focus restore) ---------- */
export function openModal({ title, body, actions = [] }) {
  const titleId = `modal-${Math.random().toString(36).slice(2, 8)}`;
  const dialog = el('dialog', { class: 'modal', 'aria-labelledby': titleId });
  const close = () => dialog.close();
  dialog.append(
    el('div', { class: 'modal__head' }, el('h2', { class: 't-h2', id: titleId }, title),
      el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close dialog', onClick: close }, icon('close'))),
    body instanceof Node ? body : el('p', {}, body ?? ''),
    el('div', { class: 'modal__actions' }, actions.map((a) => el('button', { class: `btn ${a.class || ''}`, type: 'button', onClick: () => a.onClick?.(close) }, a.label))));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); }); // backdrop click
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog); dialog.showModal();
  return { dialog, close };
}

/** Resolves true if confirmed, false if cancelled/dismissed. Use before destructive actions. */
export function confirmDialog({ title = 'Are you sure?', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const { dialog } = openModal({ title, body: message, actions: [
      { label: cancelText, class: 'btn--ghost', onClick: (close) => close() },
      { label: confirmText, class: danger ? 'btn--danger' : '', onClick: (close) => { result = true; close(); } }] });
    dialog.addEventListener('close', () => resolve(result));
  });
}

/* ---------- Tabs (roving tabindex, arrow/Home/End keys) ---------- */
export function initTabs(root) {
  if (root.dataset.ready) return; root.dataset.ready = '1';
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const select = (tab, focus = false) => tabs.forEach((t) => {
    const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on; if (on && focus) t.focus();
  });
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      const map = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 };
      if (e.key in map) { e.preventDefault(); select(tabs[map[e.key]], true); }
    });
  });
  select(tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0]);
}

/* ---------- Dropdown menus ---------- */
let outsideBound = false;
function bindOutsideClose() {
  if (outsideBound) return; outsideBound = true;
  document.addEventListener('click', (e) => document.querySelectorAll('.dropdown').forEach((d) => {
    const menu = d.querySelector('.dropdown__menu');
    if (menu && !menu.hidden && !d.contains(e.target)) { menu.hidden = true; d.querySelector('[data-dropdown-toggle]')?.setAttribute('aria-expanded', 'false'); }
  }));
}
export function initDropdown(root) {
  if (root.dataset.ready) return; root.dataset.ready = '1';
  const toggle = root.querySelector('[data-dropdown-toggle]'); const menu = root.querySelector('.dropdown__menu');
  const items = () => [...menu.querySelectorAll('[role="menuitem"]')];
  const setOpen = (open, focusToggle = false) => {
    menu.hidden = !open; toggle.setAttribute('aria-expanded', String(open));
    if (open) items()[0]?.focus(); else if (focusToggle) toggle.focus();
  };
  toggle.addEventListener('click', () => setOpen(menu.hidden));
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) { setOpen(false, true); return; }
    if (!['ArrowDown', 'ArrowUp'].includes(e.key) || menu.hidden) return;
    e.preventDefault(); const list = items(); const i = list.indexOf(document.activeElement);
    list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
  });
  bindOutsideClose();
  menu.addEventListener('click', (e) => { if (e.target.closest('[role="menuitem"]')) setOpen(false, true); });
}

/* ---------- Content blocks ---------- */
export const skeleton = (lines = 3) => el('div', { class: 'stack', 'aria-busy': 'true', 'aria-label': 'Loading' },
  el('span', { class: 'skeleton skeleton--title' }), ...Array.from({ length: lines }, () => el('span', { class: 'skeleton' })));

export const emptyState = ({ title, message, action } = {}) => el('div', { class: 'state' },
  el('h3', { class: 't-h3' }, title || 'Nothing here yet'), message && el('p', { class: 't-muted' }, message), action);

export const errorState = ({ title = 'Could not load content', message = 'Something went wrong.', onRetry } = {}) => el('div', { class: 'state state--error', role: 'alert' },
  el('h3', { class: 't-h3 state__title' }, title), el('p', { class: 't-muted' }, message),
  onRetry && el('button', { class: 'btn btn--ghost', type: 'button', onClick: onRetry }, 'Try again'));

export function avatar({ name = '', src = '', size = '2.5rem' } = {}) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?';
  const node = el('span', { class: 'avatar' }); node.style.setProperty('--size', size);
  if (src && isSafeUrl(src)) node.append(el('img', { src, alt: name ? `${name}'s avatar` : 'User avatar', loading: 'lazy' }));
  else { node.setAttribute('role', 'img'); node.setAttribute('aria-label', name || 'User'); node.append(initials); }
  return node;
}

/** Page buttons with an ellipsis for long ranges. onChange(newPage) is called on click. */
export function pagination({ page, totalPages, onChange }) {
  const nums = new Set([1, totalPages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= totalPages));
  const sorted = [...nums].sort((a, b) => a - b); const items = []; let prev = 0;
  for (const n of sorted) { if (n - prev > 1) items.push(el('li', { 'aria-hidden': 'true' }, '…')); prev = n;
    items.push(el('li', {}, el('button', { type: 'button', 'aria-label': `Page ${n}`, 'aria-current': n === page ? 'page' : null, onClick: () => onChange(n) }, String(n)))); }
  const step = (label, to, off) => el('li', {}, el('button', { type: 'button', 'aria-label': label, disabled: off, onClick: () => onChange(to) }, label === 'Previous page' ? '‹' : '›'));
  return el('nav', { class: 'pagination', 'aria-label': 'Pagination' }, el('ul', {}, step('Previous page', page - 1, page <= 1), items, step('Next page', page + 1, page >= totalPages)));
}

/* ---------- Forms ---------- */
export function setFieldError(input, message) {
  const field = input.closest('.field'); let err = field.querySelector('.field__error');
  if (!message) { err?.remove(); input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); return; }
  if (!err) { err = el('p', { class: 'field__error', id: `${input.id}-error` }); field.append(err); }
  err.textContent = message; input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', err.id);
}

/** Runs async fn while disabling the button (prevents double submits). Always restores the button. */
export async function withSubmitLock(button, fn) {
  if (button.disabled) return;
  button.disabled = true; button.classList.add('is-loading');
  try { return await fn(); } finally { button.disabled = false; button.classList.remove('is-loading'); }
}

/** Previews a chosen image. Client-side checks only (type and size); storage rules must repeat these later. */
export function initImagePreview(input, container, { maxMB = 5, types = ['image/jpeg', 'image/png', 'image/webp'] } = {}) {
  let url;
  input.addEventListener('change', () => {
    if (url) URL.revokeObjectURL(url); container.replaceChildren();
    const file = input.files?.[0]; if (!file) return;
    if (!types.includes(file.type)) { setFieldError(input, 'Please choose a JPEG, PNG or WebP image.'); input.value = ''; return; }
    if (file.size > maxMB * 1024 * 1024) { setFieldError(input, `Image must be smaller than ${maxMB} MB.`); input.value = ''; return; }
    setFieldError(input, ''); url = URL.createObjectURL(file);
    const img = el('img', { alt: 'Selected image preview' }); img.src = url; /* blob: URL created by us, not user text */ container.append(img);
  });
}
