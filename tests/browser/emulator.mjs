// Emulates the parts of Supabase Auth (GoTrue), PostgREST and Storage that Orvya uses, so the REAL vendored client can be tested in a real browser.
// It is an emulator, not Supabase: it proves our client code behaves correctly given these server responses; it cannot prove the real server behaves identically.
import { randomUUID, randomBytes } from 'node:crypto';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const TEST_URL = 'https://orvya-test.supabase.co';
export const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export function createBackend({ confirmEmail = true } = {}) {
  const s = { confirmEmail, users: new Map(), profiles: new Map(), restrictions: new Map(), tokens: new Map(), refresh: new Map(), codes: new Map(), outbox: [], uploads: [],
    log: [], rateLimit: false, down: false, base: 'http://localhost' };
  const userJson = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.confirmed ? new Date().toISOString() : null,
    app_metadata: { provider: 'email' }, user_metadata: { display_name: u.display_name }, created_at: new Date().toISOString() });
  const session = (u) => {
    const sid = randomUUID(); const exp = Math.floor(Date.now() / 1000) + 3600;
    const access = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', exp, session_id: sid })}.sig${randomBytes(6).toString('hex')}`;
    const refresh = randomBytes(8).toString('hex'); s.tokens.set(access, u.id); s.refresh.set(refresh, u.id);
    return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: refresh, user: userJson(u) };
  };
  const err = (status, error_code, msg) => ({ status, body: { code: status, error_code, msg } });
  const who = (req) => { const t = (req.headers.authorization || '').replace(/^Bearer /i, ''); const id = s.tokens.get(t); return id ? [...s.users.values()].find((u) => u.id === id) : null; };
  const mail = (type, to, extra = {}) => { const code = randomBytes(10).toString('hex'); s.codes.set(code, { type, email: to }); s.outbox.push({ type, to, code, ...extra }); return code; };

  function handle(req) {
    const url = new URL(req.url); const path = url.pathname; const m = req.method; const body = req.postData ? safeJson(req.postData) : {};
    s.log.push(`${m} ${path}${url.search}`);
    if (s.down) return { abort: true };
    // ---------- Auth ----------
    if (path === '/auth/v1/signup' && m === 'POST') {
      if (s.rateLimit) return err(429, 'over_email_send_rate_limit', 'email rate limit exceeded');
      if (!body.password || body.password.length < 8) return err(422, 'weak_password', 'Password should be at least 8 characters.');
      const email = String(body.email).toLowerCase(); const existing = s.users.get(email);
      if (existing) return { status: 200, body: { ...userJson({ ...existing, id: randomUUID(), confirmed: false }), identities: [] } };   // real Supabase hides that the email exists
      const u = { id: randomUUID(), email, password: body.password, confirmed: !s.confirmEmail, display_name: body.data?.display_name ?? '' };
      s.users.set(email, u); s.profiles.set(u.id, { id: u.id, display_name: (u.display_name || 'New member').slice(0, 60), username: null, avatar_url: null, bio: null, location: null, headline: null, created_at: new Date().toISOString() });
      if (s.confirmEmail) { mail('signup', email); return { status: 200, body: userJson(u) }; }
      return { status: 200, body: session(u) };
    }
    if (path === '/auth/v1/token' && m === 'POST') {
      const grant = url.searchParams.get('grant_type');
      if (s.rateLimit && grant === 'password') return err(429, 'over_request_rate_limit', 'Too many requests');
      if (grant === 'password') {
        const u = s.users.get(String(body.email).toLowerCase());
        if (!u || u.password !== body.password) return err(400, 'invalid_credentials', 'Invalid login credentials');
        if (!u.confirmed) return err(400, 'email_not_confirmed', 'Email not confirmed');
        return { status: 200, body: session(u) };
      }
      if (grant === 'pkce') {
        const c = s.codes.get(body.auth_code); if (!c) return err(400, 'flow_state_not_found', 'invalid flow state, no valid flow state found');
        s.codes.delete(body.auth_code); const u = s.users.get(c.email); if (c.type === 'signup') u.confirmed = true;
        return { status: 200, body: { ...session(u), redirect_type: c.type === 'recovery' ? 'recovery' : 'signup' } };
      }
      if (grant === 'refresh_token') {
        const id = s.refresh.get(body.refresh_token); const u = id && [...s.users.values()].find((x) => x.id === id);
        return u ? { status: 200, body: session(u) } : err(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
      }
    }
    if (path === '/auth/v1/user') {
      const u = who(req); if (!u) return err(403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
      if (m === 'GET') return { status: 200, body: userJson(u) };
      if (m === 'PUT') {
        if (body.password) { if (body.password.length < 8) return err(422, 'weak_password', 'weak'); if (body.password === u.password) return err(422, 'same_password', 'New password should be different from the old password.'); u.password = body.password; }
        return { status: 200, body: userJson(u) };
      }
    }
    if (path === '/auth/v1/logout' && m === 'POST') {
      const u = who(req); if (!u) return err(403, 'session_not_found', 'gone');
      if (url.searchParams.get('scope') === 'global') for (const [t, id] of s.tokens) if (id === u.id) s.tokens.delete(t);
      s.tokens.delete((req.headers.authorization || '').replace(/^Bearer /i, '')); return { status: 204, body: null };
    }
    if (path === '/auth/v1/recover' && m === 'POST') {
      if (s.rateLimit) return err(429, 'over_email_send_rate_limit', 'email rate limit exceeded');
      const email = String(body.email).toLowerCase(); if (s.users.has(email)) mail('recovery', email); return { status: 200, body: {} };
    }
    if (path === '/auth/v1/resend' && m === 'POST') {
      if (s.rateLimit) return err(429, 'over_email_send_rate_limit', 'email rate limit exceeded');
      const email = String(body.email).toLowerCase(); const u = s.users.get(email); if (u && !u.confirmed) mail('signup', email); return { status: 200, body: {} };
    }
    // ---------- PostgREST (emulating the RLS rules from migration 0002) ----------
    if (path === '/rest/v1/profiles') {
      const q = url.searchParams; const me = who(req);
      if (m === 'GET') {
        let rows = [...s.profiles.values()]; if (q.get('id')) rows = rows.filter((r) => `eq.${r.id}` === q.get('id')); if (q.get('username')) rows = rows.filter((r) => `eq.${r.username}` === q.get('username'));
        const cols = (q.get('select') || '*').split(',').map((c) => c.trim()); s.lastProfileSelect = cols;
        return { status: 200, body: rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]]))) };
      }
      if (m === 'PATCH') {
        const id = (q.get('id') || '').replace('eq.', ''); const row = s.profiles.get(id);
        if (!me || !row || me.id !== id || s.restrictions.has(id)) return { status: 200, body: [] };                // RLS hides the row from the update: 0 rows changed
        if (body.username && [...s.profiles.values()].some((p) => p.username === body.username && p.id !== id)) return { status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_key"' } };
        if (body.display_name !== undefined && (!body.display_name || body.display_name.length > 60)) return { status: 400, body: { code: '23514', message: 'check constraint' } };
        s.lastPatch = body; Object.assign(row, body); return { status: 200, body: [{ ...row }] };
      }
    }
    if (path === '/rest/v1/account_restrictions' && m === 'GET') {
      const me = who(req); const r = me && s.restrictions.get(me.id); return { status: 200, body: r ? [{ reason: r }] : [] };
    }
    // ---------- Storage (emulating the folder rule from migration 0008) ----------
    if (path.startsWith('/storage/v1/object/avatars/') && m === 'POST') {
      const me = who(req); const file = decodeURIComponent(path.replace('/storage/v1/object/avatars/', ''));
      if (!me || !file.startsWith(`${me.id}/`) || s.restrictions.has(me.id)) return { status: 403, body: { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' } };
      s.uploads.push({ file, size: req.postData?.length ?? 0, type: req.headers['content-type'] }); return { status: 200, body: { Key: `avatars/${file}`, Id: randomUUID() } };
    }
    if (path.startsWith('/storage/v1/object/public/avatars/')) return { status: 200, body: PNG_1PX, binary: 'image/png' };
    return { status: 404, body: { message: `emulator: no route for ${m} ${path}` } };
  }
  return {
    state: s, handle,
    link: (type, to) => { const e = [...s.outbox].reverse().find((x) => x.type === type && x.to === to); return e ? `${s.base}/${type === 'signup' ? 'auth-callback' : 'reset-password'}.html?code=${e.code}` : null; },
    emails: (type, to) => s.outbox.filter((e) => (!type || e.type === type) && (!to || e.to === to)),
    addConfirmedUser: (email, password, display_name = 'Test User') => { const u = { id: randomUUID(), email, password, confirmed: true, display_name }; s.users.set(email, u);
      s.profiles.set(u.id, { id: u.id, display_name, username: null, avatar_url: null, bio: null, location: null, headline: null, created_at: '2026-10-01T10:00:00Z' }); return u; },
    revokeAllSessions: () => { s.tokens.clear(); s.refresh.clear(); },
    restrict: (email, reason) => s.restrictions.set(s.users.get(email).id, reason),
    count: (re) => s.log.filter((l) => re.test(l)).length,
  };
}
const safeJson = (t) => { try { return JSON.parse(t); } catch { return {}; } };

/** Wires a puppeteer page to the emulator (and serves a test config.js), including CORS. */
export async function attach(page, backend, base) {
  backend.state.base = base; await page.setRequestInterception(true);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
  page.on('request', (req) => {
    const u = req.url();
    if (u === `${base}/js/config.js`) return req.respond({ status: 200, contentType: 'text/javascript', body: `export const SUPABASE_URL = '${TEST_URL}'; export const SUPABASE_ANON_KEY = 'test-anon-key-0123456789abcdef';` });
    if (!u.startsWith(TEST_URL)) return req.continue();
    if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
    const r = backend.handle({ url: u, method: req.method(), headers: req.headers(), postData: req.postData() });
    if (r.abort) return req.abort('internetdisconnected');
    if (r.binary) return req.respond({ status: r.status, headers: { ...cors, 'content-type': r.binary }, body: r.body });
    return req.respond({ status: r.status, headers: { ...cors, 'content-type': 'application/json' }, body: r.body === null ? '' : JSON.stringify(r.body) });
  });
}
