// Behaviour for login, register, forgot-password, reset-password and auth-callback pages (chosen by <body data-page="...">).
import { el, setFieldError, withSubmitLock, toast, icon } from './ui.js';
import { initAuth, signIn, signUp, resendConfirmation, sendPasswordReset, updatePassword, signOut, isAuthConfigured } from './auth.js';
import { validate, required, email as emailRule, password as passwordRule, maxLength, passwordIssues } from './validation.js';
import { safeNext, parseAuthRedirectError } from './auth-utils.js';

const $ = (id) => document.getElementById(id);
const query = () => new URLSearchParams(location.search);

export function showAlert(box, type, message, ...extra) {
  box.hidden = false; box.className = `alert alert--${type}`; box.setAttribute('role', type === 'error' ? 'alert' : 'status');
  box.replaceChildren(el('span', {}, message), ...extra.filter(Boolean));
}
const hideAlert = (box) => { box.hidden = true; box.replaceChildren(); };
const REASONS = { login_required: ['info', 'Please log in to continue.'], expired: ['warning', 'Your session expired. Please log in again.'], signed_out: ['info', 'You have been signed out.'],
  verified: ['success', 'Email confirmed. You can log in now.'], reset: ['success', 'Password changed. Log in with your new password.'] };

function initPasswordToggles() {
  document.querySelectorAll('[data-password-toggle]').forEach((btn) => {
    const input = $(btn.dataset.passwordToggle);
    btn.addEventListener('click', () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; btn.setAttribute('aria-pressed', String(show)); btn.textContent = show ? 'Hide' : 'Show'; });
  });
}
function initRequirements(input, list) {
  const rules = [['8+ characters', (p) => p.length >= 8], ['lower case', (p) => /[a-z]/.test(p)], ['upper case', (p) => /[A-Z]/.test(p)], ['a number', (p) => /\d/.test(p)]];
  list.replaceChildren(...rules.map(([t]) => el('li', { 'data-met': 'false' }, t)));
  input.addEventListener('input', () => [...list.children].forEach((li, i) => li.setAttribute('data-met', String(rules[i][1](input.value)))));
}
function offlineGuard(form, box) {
  if (isAuthConfigured()) return false;
  showAlert(box, 'warning', 'Orvya is not connected to its database yet, so accounts are switched off. (Site owner: fill in js/config.js, see docs/AUTH.md.)');
  form.querySelectorAll('input, button').forEach((x) => { x.disabled = true; }); return true;
}
function check(rules, values, fieldIds) {
  const { valid, errors } = validate(values, rules);
  for (const k of fieldIds) setFieldError($(k), errors[k]);
  if (!valid) $(Object.keys(errors)[0]).focus();
  return valid;
}
function resendButton(email, box) {
  const btn = el('button', { class: 'btn btn--ghost btn--sm', type: 'button' }, 'Resend email');
  // Not withSubmitLock: that helper re-enables the button when it finishes, which would cancel the cooldown.
  btn.addEventListener('click', async () => {
    if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Sending…';
    const r = await resendConfirmation(email);
    if (!r.ok) { btn.disabled = false; btn.textContent = 'Resend email'; showAlert(box, 'error', r.message); return; }
    toast('Confirmation email sent. Check your inbox and spam folder.', 'success');
    let wait = 60; btn.textContent = `Resend in ${wait}s`;
    const t = setInterval(() => { wait -= 1; if (wait <= 0) { clearInterval(t); btn.disabled = false; btn.textContent = 'Resend email'; } else btn.textContent = `Resend in ${wait}s`; }, 1000);
  });
  return btn;
}

export async function mountLogin() {
  const form = $('login-form'), box = $('alert'); initPasswordToggles();
  const reason = REASONS[query().get('reason')]; if (reason) showAlert(box, ...reason);
  if (offlineGuard(form, box)) return;
  const s = await initAuth(); const next = safeNext(query().get('next'));
  if (s.user) { location.replace(next); return; }
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideAlert(box);
    const v = { email: $('email').value, password: $('password').value };
    if (!check({ email: [required('Email'), emailRule()], password: [required('Password')] }, v, ['email', 'password'])) return;
    await withSubmitLock(form.querySelector('[type=submit]'), async () => {
      const r = await signIn(v);
      if (r.ok) { location.replace(next); return; }
      showAlert(box, 'error', r.message, r.code === 'email_not_confirmed' ? resendButton(v.email, box) : null);
      $('password').value = ''; $('password').focus();
    });
  });
}

export async function mountRegister() {
  const form = $('register-form'), box = $('alert'); initPasswordToggles(); initRequirements($('password'), $('req-list'));
  if (offlineGuard(form, box)) return;
  const s = await initAuth(); if (s.user) { location.replace('index.html'); return; }
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideAlert(box);
    const v = { display_name: $('display_name').value, email: $('email').value, password: $('password').value, confirm: $('confirm').value };
    const rules = { display_name: [required('Display name'), maxLength(60, 'Display name')], email: [required('Email'), emailRule()], password: [required('Password'), passwordRule()],
      confirm: [(x) => (x === v.password ? null : 'Passwords do not match.')] };
    if (!check(rules, v, ['display_name', 'email', 'password', 'confirm'])) return;
    if (!$('agree').checked) { showAlert(box, 'error', 'Please agree to the Terms of Use and Privacy Policy to create an account.'); $('agree').focus(); return; }
    await withSubmitLock(form.querySelector('[type=submit]'), async () => {
      const r = await signUp({ email: v.email, password: v.password, displayName: v.display_name });
      if (!r.ok) { showAlert(box, 'error', r.message); return; }
      if (!r.needsEmailConfirmation) { location.replace('index.html?welcome=1'); return; }
      form.hidden = true; $('check-email').hidden = false; $('sent-to').textContent = v.email.trim();
      $('resend-slot').replaceChildren(resendButton(v.email, $('check-alert'))); $('check-email').querySelector('h2').focus();
    });
  });
}

export async function mountForgot() {
  const form = $('forgot-form'), box = $('alert'); if (offlineGuard(form, box)) return;
  await initAuth();
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideAlert(box); const v = { email: $('email').value };
    if (!check({ email: [required('Email'), emailRule()] }, v, ['email'])) return;
    await withSubmitLock(form.querySelector('[type=submit]'), async () => {
      const r = await sendPasswordReset(v.email);
      if (!r.ok) { showAlert(box, 'error', r.message); return; }
      form.hidden = true; $('sent').hidden = false; $('sent').querySelector('h2').focus();   // same message whether or not the account exists
    });
  });
}

export async function mountReset() {
  const form = $('reset-form'), box = $('alert'); initPasswordToggles(); initRequirements($('password'), $('req-list'));
  if (offlineGuard(form, box)) { $('reset-loading').hidden = true; return; }
  const arrivedByLink = /[?&]code=/.test(location.search) || /type=recovery/.test(location.hash);   // read BEFORE the client cleans the URL
  let recovery = false; document.addEventListener('orvya:recovery', () => { recovery = true; });
  const s = await initAuth(); $('reset-loading').hidden = true;
  if (!(s.user && (arrivedByLink || recovery))) { $('reset-invalid').hidden = false; form.hidden = true; return; }
  form.hidden = false; $('password').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideAlert(box); const v = { password: $('password').value, confirm: $('confirm').value };
    if (!check({ password: [required('Password'), passwordRule()], confirm: [(x) => (x === v.password ? null : 'Passwords do not match.')] }, v, ['password', 'confirm'])) return;
    await withSubmitLock(form.querySelector('[type=submit]'), async () => {
      const r = await updatePassword(v.password);
      if (!r.ok) { showAlert(box, 'error', r.message); return; }
      await signOut(); location.replace('login.html?reason=reset');      // make them log in once with the new password
    });
  });
}

export async function mountCallback() {
  const status = $('status'), actions = $('actions');
  const redirectError = parseAuthRedirectError(location.href);
  const showProblem = (msg) => { $('spinner').hidden = true; status.textContent = msg; actions.hidden = false; };
  if (redirectError) { showProblem(redirectError.message); return; }
  if (!isAuthConfigured()) { showProblem('Orvya is not connected to its database yet.'); return; }
  const s = await initAuth();        // the client exchanges the one-time code in the URL for a session during initialisation
  if (s.user) { location.replace('index.html?welcome=1'); return; }
  showProblem('If you have just confirmed your email, you can log in now. If this page was opened on a different device, log in there.');
}

const pages = { login: mountLogin, register: mountRegister, 'forgot-password': mountForgot, 'reset-password': mountReset, 'auth-callback': mountCallback };
pages[document.body.dataset.page]?.();
