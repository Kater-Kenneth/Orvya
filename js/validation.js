// Pure validation helpers (no DOM). Client-side checks only: the database must enforce the same rules (Milestone 3).
const str = (v) => (v == null ? '' : String(v)).trim();

export const required = (label = 'This field') => (v) => (str(v) ? null : `${label} is required.`);
export const minLength = (n, label = 'This field') => (v) => (str(v).length >= n || !str(v) ? null : `${label} must be at least ${n} characters.`);
export const maxLength = (n, label = 'This field') => (v) => (str(v).length <= n ? null : `${label} must be at most ${n} characters.`);
export const email = (label = 'Email') => (v) => (!str(v) || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str(v)) ? null : `${label} must be a valid email address.`);
export const httpUrl = (label = 'URL') => (v) => (!str(v) || isHttpUrl(v) ? null : `${label} must start with http:// or https://.`);

/** Absolute http(s) URL only. Use for user-supplied external links. */
export function isHttpUrl(value) {
  try { const u = new URL(str(value)); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
}

/** Allows relative URLs plus http, https, mailto, tel. Blocks javascript:, data:, etc. */
export function isSafeUrl(value) {
  try { return ['http:', 'https:', 'mailto:', 'tel:'].includes(new URL(str(value), 'http://relative.invalid').protocol); } catch { return false; }
}

/** Returns a list of unmet password requirements (empty list = acceptable). */
export function passwordIssues(pw) {
  const p = String(pw ?? ''); const issues = [];
  if (p.length < 8) issues.push('at least 8 characters');
  if (!/[a-z]/.test(p)) issues.push('a lowercase letter');
  if (!/[A-Z]/.test(p)) issues.push('an uppercase letter');
  if (!/\d/.test(p)) issues.push('a number');
  return issues;
}
export const password = () => (v) => { const i = passwordIssues(v); return i.length ? `Password needs ${i.join(', ')}.` : null; };

/** validate(values, {field: [validator, ...]}) -> { valid, errors: {field: firstMessage} } */
export function validate(values, rules) {
  const errors = {};
  for (const [field, validators] of Object.entries(rules)) {
    for (const check of validators) { const msg = check(values[field]); if (msg) { errors[field] = msg; break; } }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
