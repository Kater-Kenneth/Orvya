// Authentication service. Every action returns { ok: true, ... } or { ok: false, message, code } and never throws,
// so pages can show friendly messages. No passwords, tokens or emails are ever logged.
// SECURITY: this file only drives the UI. Real protection is enforced by the database (Row Level Security) and Supabase Auth.
import { getClient, isConfigured } from './supabase.js';
import { explainAuthError, normaliseEmail, safeNext } from './auth-utils.js';

const state = { ready: false, user: null, profile: null, restriction: null };
const emit = () => document.dispatchEvent(new CustomEvent('orvya:auth', { detail: { ...state } }));
const fail = (err) => { const e = explainAuthError(err); return { ok: false, message: e.message, code: e.code, retryable: e.retryable }; };
const url = (page) => new URL(page, location.href).href;      // works at the site root or in a sub-folder

export const authState = () => ({ ...state });
export const isSignedIn = () => !!state.user;
export const isAuthConfigured = isConfigured;

async function loadExtras(user) {
  const sb = getClient(); if (!sb || !user) { state.profile = null; state.restriction = null; return; }
  const [p, r] = await Promise.all([
    sb.from('profiles').select('id, display_name, username, avatar_url').eq('id', user.id).maybeSingle(),
    sb.from('account_restrictions').select('reason').eq('user_id', user.id).maybeSingle(),    // RLS: a user can only ever see their own row
  ]);
  state.profile = p.data ?? null; state.restriction = r.data ?? null;
}
function setUser(session) {
  const u = session?.user ?? null;
  state.user = u ? { id: u.id, email: u.email, emailConfirmed: !!u.email_confirmed_at } : null;
}

let initPromise = null;
/** Restores the session (from storage, or from a confirmation/recovery link) and starts listening for changes. Safe to call many times. */
export function initAuth() {
  initPromise ??= (async () => {
    const sb = getClient();
    if (!sb) { state.ready = true; emit(); return authState(); }
    const { data } = await sb.auth.getSession();
    setUser(data.session); await loadExtras(state.user); state.ready = true; emit();
    sb.auth.onAuthStateChange((event, session) => {
      // Do not await Supabase calls inside this callback (it can deadlock the client): defer to the next tick.
      setTimeout(async () => {
        const hadUser = !!state.user; setUser(session);
        if (event === 'SIGNED_OUT' || !state.user) { state.profile = null; state.restriction = null; } else if (event !== 'TOKEN_REFRESHED') await loadExtras(state.user);
        emit();
        if (event === 'PASSWORD_RECOVERY') document.dispatchEvent(new CustomEvent('orvya:recovery'));
        if (event === 'SIGNED_OUT' && hadUser && document.body.dataset.protected === 'true') location.replace(`login.html?reason=signed_out&next=${encodeURIComponent(safeNext(location.pathname.split('/').pop() + location.search))}`);
      }, 0);
    });
    return authState();
  })();
  return initPromise;
}

/** Re-reads the signed-in person's profile/restriction (e.g. after they edit their profile) and refreshes the header. */
export async function refreshProfile() { await loadExtras(state.user); emit(); }

export async function signUp({ email, password, displayName }) {
  const sb = getClient(); if (!sb) return fail({ code: 'unconfigured' });
  const { data, error } = await sb.auth.signUp({ email: normaliseEmail(email), password,
    options: { data: { display_name: displayName.trim().slice(0, 60) }, emailRedirectTo: url('auth-callback.html') } });
  if (error) return fail(error);
  return { ok: true, needsEmailConfirmation: !data.session };   // with confirmation ON there is no session until the link is clicked
}
export async function signIn({ email, password }) {
  const sb = getClient(); if (!sb) return fail({ code: 'unconfigured' });
  const { error } = await sb.auth.signInWithPassword({ email: normaliseEmail(email), password });
  return error ? fail(error) : { ok: true };
}
export async function signOut({ everywhere = false } = {}) {
  const sb = getClient(); if (!sb) return { ok: true };
  const { error } = await sb.auth.signOut({ scope: everywhere ? 'global' : 'local' });
  if (error && !/session/i.test(error.message)) return fail(error);   // an already-missing session is a successful sign-out
  setUser(null); state.profile = null; state.restriction = null; emit(); return { ok: true };
}
export async function resendConfirmation(email) {
  const sb = getClient(); if (!sb) return fail({ code: 'unconfigured' });
  const { error } = await sb.auth.resend({ type: 'signup', email: normaliseEmail(email), options: { emailRedirectTo: url('auth-callback.html') } });
  return error ? fail(error) : { ok: true };
}
/** Always reports success for unknown emails (so nobody can use this form to discover who has an account). */
export async function sendPasswordReset(email) {
  const sb = getClient(); if (!sb) return fail({ code: 'unconfigured' });
  const { error } = await sb.auth.resetPasswordForEmail(normaliseEmail(email), { redirectTo: url('reset-password.html') });
  if (error && ['over_request_rate_limit', 'over_email_send_rate_limit'].includes(error.code)) return fail(error);
  if (error && /fetch|network/i.test(error.message)) return fail(error);
  return { ok: true };
}
export async function updatePassword(password) {
  const sb = getClient(); if (!sb) return fail({ code: 'unconfigured' });
  const { error } = await sb.auth.updateUser({ password });
  return error ? fail(error) : { ok: true };
}

/**
 * Page guard. Asks the server to validate the session (getUser), not just the copy in browser storage.
 * Returns the user, or redirects to login (remembering where the person wanted to go) and returns null.
 */
export async function requireAuth() {
  const sb = getClient(); await initAuth();
  const here = safeNext(location.pathname.split('/').pop() + location.search, 'index.html');
  const go = (reason) => { location.replace(`login.html?reason=${reason}&next=${encodeURIComponent(here)}`); return null; };
  if (!sb || !state.user) return go('login_required');
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user) { const e = explainAuthError(error); if (e.retryable) return state.user; await signOut(); return go('expired'); }
  return state.user;
}
/** Call when any API call returns an auth error: if the session is truly gone, sign out and send the person to log in. */
export async function handleApiError(error) {
  const e = explainAuthError(error);
  if (e.sessionLost) { await signOut(); location.replace(`login.html?reason=expired&next=${encodeURIComponent(safeNext(location.pathname.split('/').pop() + location.search))}`); }
  return e;
}
