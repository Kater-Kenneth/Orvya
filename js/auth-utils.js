// Pure helpers for authentication (no DOM, no network) so they can be unit-tested.

/**
 * Open-redirect protection. After login we may send people back to the page they wanted ("?next=").
 * ONLY plain same-site page names (optionally with a simple query/hash) are accepted. Everything else
 * (absolute URLs, //host, javascript:, backslashes, encoded tricks, path traversal) falls back to a safe default.
 */
export function safeNext(next, fallback = 'index.html') {
  if (typeof next !== 'string' || next.length === 0 || next.length > 200) return fallback;
  return /^[a-z0-9][a-z0-9_-]*\.html(\?[a-zA-Z0-9=&_.%-]*)?(#[a-zA-Z0-9_-]*)?$/.test(next) && !next.includes('%2f') && !next.includes('%2F') && !next.includes('%5c') && !next.includes('%5C') ? next : fallback;
}

const FRIENDLY = {
  invalid_credentials: 'Email or password is incorrect.',
  email_not_confirmed: 'Please confirm your email first. Check your inbox, or resend the confirmation email.',
  weak_password: 'That password is too weak. Use at least 8 characters with upper case, lower case and a number.',
  same_password: 'Choose a password you have not used for this account before.',
  over_request_rate_limit: 'Too many attempts. Please wait a few minutes and try again.',
  over_email_send_rate_limit: 'Too many emails requested. Please wait a few minutes before trying again.',
  signup_disabled: 'Sign-ups are temporarily closed.',
  user_banned: 'This account is restricted. Please contact support.',
  otp_expired: 'That link has expired or was already used. Please request a new one.',
  flow_state_not_found: 'That link is no longer valid. Please request a new one.',
  flow_state_expired: 'That link has expired. Please request a new one.',
  validation_failed: 'Please check the details you entered.',
  email_address_invalid: 'Please enter a valid email address.',
  session_expired: 'Your session has expired. Please log in again.',
  session_not_found: 'Your session has ended. Please log in again.',
  refresh_token_not_found: 'Your session has ended. Please log in again.',
  refresh_token_already_used: 'Your session has ended. Please log in again.',
  bad_jwt: 'Your session is no longer valid. Please log in again.',
  user_not_found: 'Your session is no longer valid. Please log in again.',
};
const SESSION_CODES = new Set(['session_expired', 'session_not_found', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt', 'user_not_found']);

/** Turns a Supabase auth error into { message, code, sessionLost, retryable }. Never exposes raw server text. */
export function explainAuthError(err) {
  if (!err) return { message: '', code: null, sessionLost: false, retryable: false };
  const code = err.code || err.error_code || null;
  const name = err.name || '';
  const status = err.status ?? null;
  if (/Retryable|Fetch|Network/i.test(name) || status === 0 || /failed to fetch|networkerror|load failed/i.test(String(err.message))) {
    return { message: 'We could not reach Orvya. Check your internet connection and try again.', code: 'network', sessionLost: false, retryable: true };
  }
  if (code && FRIENDLY[code]) return { message: FRIENDLY[code], code, sessionLost: SESSION_CODES.has(code), retryable: code.startsWith('over_') };
  if (status === 429) return { message: FRIENDLY.over_request_rate_limit, code: 'over_request_rate_limit', sessionLost: false, retryable: true };
  if (status === 401 || status === 403) return { message: FRIENDLY.session_expired, code: 'session_expired', sessionLost: true, retryable: false };
  if (status >= 500) return { message: 'Something went wrong on our side. Please try again in a moment.', code: 'server', sessionLost: false, retryable: true };
  return { message: 'Something went wrong. Please try again.', code: code || 'unknown', sessionLost: false, retryable: false };
}

/** Supabase redirects errors to the page URL as hash or query parameters (e.g. #error_code=otp_expired). */
export function parseAuthRedirectError(urlLike) {
  const u = new URL(urlLike, 'http://localhost');
  const p = new URLSearchParams(u.hash.replace(/^#/, '')); for (const [k, v] of u.searchParams) if (!p.has(k)) p.set(k, v);
  const code = p.get('error_code') || (p.get('error') ? 'unknown' : null);
  return code ? explainAuthError({ code }) : null;
}

export const USERNAME_RULE = /^[a-z0-9_]{3,30}$/;
export const normaliseUsername = (v) => String(v ?? '').trim().toLowerCase().replace(/^@/, '');
export const normaliseEmail = (v) => String(v ?? '').trim().toLowerCase();

/** How complete is a profile? display_name only counts once the person has changed the "New member" placeholder. */
export function profileCompletion(p) {
  const checks = [
    ['a display name', !!p?.display_name && p.display_name !== 'New member'], ['a username', !!p?.username], ['a profile photo', !!p?.avatar_url],
    ['a short bio', !!p?.bio?.trim()], ['your location', !!p?.location?.trim()],
  ];
  const missing = checks.filter(([, ok]) => !ok).map(([label]) => label);
  return { percent: Math.round(((checks.length - missing.length) / checks.length) * 100), missing };
}
