// Demo wiring for style-preview.html. Not used by the production pages.
import { toast, openModal, confirmDialog, skeleton, emptyState, errorState, avatar, pagination, setFieldError, withSubmitLock, initImagePreview, el } from './ui.js';
import { validate, required, email, password } from './validation.js';

import { logoMark } from './brand.js';
const $ = (s) => document.querySelector(s);
$('#brand-mark').append(logoMark()); $('#brand-big').append(logoMark());
document.querySelectorAll('[data-toast]').forEach((b) => b.addEventListener('click', () => toast(`This is a ${b.dataset.toast} message.`, b.dataset.toast)));
$('#open-modal').addEventListener('click', () => openModal({ title: 'Example dialog', body: 'Press Esc, click outside, or use Close. Focus returns to the button.', actions: [{ label: 'Got it', onClick: (c) => c() }] }));
$('#open-confirm').addEventListener('click', async () => {
  const ok = await confirmDialog({ title: 'Delete this post?', message: 'This cannot be undone.', confirmText: 'Delete', danger: true });
  toast(ok ? 'Confirmed.' : 'Cancelled.', ok ? 'success' : 'info');
});

// States
$('#state-skeleton').append(skeleton(3));
$('#state-empty').append(emptyState({ title: 'No results found', message: 'Try different keywords or clear your filters.', action: el('button', { class: 'btn btn--ghost', type: 'button' }, 'Clear filters') }));
$('#state-error').append(errorState({ message: 'The network request failed.', onRetry: () => toast('Retry clicked.', 'info') }));

// Avatars & pagination
$('#avatars').append(avatar({ name: 'Ada Terver' }), avatar({ name: 'Tidef iTech', size: '3.5rem' }), avatar({}));
let page = 3; const pager = $('#pager');
const draw = () => pager.replaceChildren(pagination({ page, totalPages: 12, onChange: (n) => { page = n; draw(); pager.querySelector('[aria-current="page"]')?.focus(); } }));
draw();

// Form validation + duplicate-submit lock
const form = $('#demo-form'); const fields = { name: $('#f-name'), email: $('#f-email'), password: $('#f-password') };
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const { valid, errors } = validate(Object.fromEntries(Object.entries(fields).map(([k, i]) => [k, i.value])),
    { name: [required('Name')], email: [required('Email'), email()], password: [required('Password'), password()] });
  Object.entries(fields).forEach(([k, i]) => setFieldError(i, errors[k]));
  if (!valid) { fields[Object.keys(errors)[0]].focus(); return; }
  withSubmitLock(form.querySelector('button[type=submit]'), async () => { await new Promise((r) => setTimeout(r, 1200)); toast('Form is valid (demo only, nothing was sent).', 'success'); });
});
initImagePreview($('#f-image'), $('#image-preview'));
