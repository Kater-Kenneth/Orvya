// Authentication lifecycle in a real browser: the REAL vendored Supabase client talking to an emulated Supabase (see emulator.mjs).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSite, launch } from './support.mjs';
import { createBackend, attach, PNG_1PX, TEST_URL } from './emulator.mjs';

let site, browser, base; const dir = mkdtempSync(join(tmpdir(), 'orvya-'));
before(async () => { site = await startSite(); base = site.base; browser = await launch(); });
after(async () => { await browser?.close(); site?.server.close(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PW = 'Abcdefg1', EMAIL = 'ada@example.test';
async function session(backend, { w = 1280, h = 900, keepStorage = false } = {}) {
  const p = await browser.newPage(); await p.setViewport({ width: w, height: h }); p.logs = [];
  p.on('console', (m) => p.logs.push(m.text())); p.on('pageerror', (e) => p.logs.push(`pageerror ${e.message}`));
  if (backend) await attach(p, backend, base);
  if (!keepStorage) { await p.goto(`${base}/assets/images/favicon.svg`); await p.evaluate(() => localStorage.clear()); }
  return p;
}
const go = async (p, path) => { await p.goto(`${base}/${path}`, { waitUntil: 'networkidle0' }); await sleep(350); };
const txt = (p, sel) => p.$eval(sel, (n) => n.textContent.trim());
const exists = async (p, sel) => (await p.$(sel)) !== null;
const visible = (p, sel) => p.$eval(sel, (n) => !n.hidden && getComputedStyle(n).display !== 'none').catch(() => false);
const until = (p, fn, arg) => p.waitForFunction(fn, { timeout: 8000 }, arg);
const fill = async (p, sel, v) => { await p.$eval(sel, (n) => { n.focus(); n.select(); }); await p.keyboard.press('Backspace'); if (v) await p.type(sel, v); };
async function login(p, email = EMAIL, pw = PW, next = '') {
  await go(p, `login.html${next ? `?next=${encodeURIComponent(next)}` : ''}`); await fill(p, '#email', email); await fill(p, '#password', pw);
  await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => {}), p.click('#login-form [type=submit]')]); await sleep(500);
}
const authKeys = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('orvya-auth')));
const newBackend = (o) => { const b = createBackend(o); b.addConfirmedUser(EMAIL, PW, 'Test User'); return b; };

describe('when the project is not configured yet (placeholder config)', () => {
  it('auth pages explain it and disable the forms; nothing crashes', async () => {
    for (const page of ['login.html', 'register.html', 'forgot-password.html']) {
      const p = await session(null); await go(p, page);
      assert.match(await txt(p, '#alert'), /not connected to its database/); assert.equal(await p.$$eval('main form input, main form button', (n) => n.length > 0 && n.every((x) => x.disabled)), true, page);
      assert.deepEqual(p.logs.filter((l) => /pageerror/.test(l)), [], page); await p.close();
    }
  });
  it('protected pages send visitors to log in; profiles say they are switched off', async () => {
    const p = await session(null); await go(p, 'settings.html'); assert.match(p.url(), /login\.html\?reason=login_required&next=settings\.html/);
    await go(p, 'profile.html?u=ada'); assert.match(await txt(p, '#profile-root'), /switched off/); await p.close();
  });
});

describe('registration and email confirmation', () => {
  it('shows field errors, live password requirements, and sends nothing until the form is valid', async () => {
    const b = newBackend(); const p = await session(b); await go(p, 'register.html');
    await p.click('#register-form [type=submit]'); await sleep(200);
    for (const id of ['display_name', 'email', 'password']) assert.equal(await p.$eval(`#${id}`, (n) => n.getAttribute('aria-invalid')), 'true', id);
    assert.equal(await p.$eval('#confirm', (n) => n.getAttribute('aria-invalid')), null, 'confirm only complains once it differs from a typed password');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'display_name', 'focus moves to the first problem');
    await fill(p, '#display_name', 'Ada'); await fill(p, '#email', 'not-an-email'); await fill(p, '#password', 'abc');
    assert.deepEqual(await p.$$eval('#req-list li', (l) => l.map((x) => x.dataset.met)), ['false', 'true', 'false', 'false']);
    await fill(p, '#password', PW); assert.deepEqual(await p.$$eval('#req-list li', (l) => l.map((x) => x.dataset.met)), ['true', 'true', 'true', 'true']);
    await fill(p, '#confirm', 'Different1'); await p.click('#register-form [type=submit]'); await sleep(200);
    assert.match(await txt(p, '#email ~ .field__error, #email-error'), /valid email/); assert.match(await txt(p, '#confirm-error'), /do not match/);
    await fill(p, '#email', 'new@example.test'); await fill(p, '#confirm', PW); await p.click('#register-form [type=submit]'); await sleep(200);
    assert.match(await txt(p, '#alert'), /Terms of Use/); assert.equal(b.count(/signup/), 0, 'nothing sent while invalid'); await p.close();
  });
  it('creates the account, asks for email confirmation, stores no session, and never puts the password in a URL', async () => {
    const b = newBackend(); const p = await session(b); await go(p, 'register.html');
    await fill(p, '#display_name', '<img src=x onerror=alert(1)>'); await fill(p, '#email', 'New@Example.test'); await fill(p, '#password', PW); await fill(p, '#confirm', PW);
    await p.click('#agree'); await p.click('#register-form [type=submit]'); await until(p, () => !document.getElementById('check-email').hidden);
    assert.equal(await txt(p, '#sent-to'), 'New@Example.test'); assert.equal(await p.$$eval('#check-email img', (n) => n.length), 0, 'display name is text, not HTML');
    assert.equal(await visible(p, '#register-form'), false); assert.equal(b.emails('signup', 'new@example.test').length, 1, 'email normalised to lower case');
    assert.deepEqual(await authKeys(p).then((k) => k.filter((x) => !x.includes('code-verifier'))), [], 'no session until confirmed');
    assert.ok(b.state.log.some((l) => /redirect_to=.*auth-callback\.html/.test(decodeURIComponent(l))), 'confirmation link returns to our callback page');
    assert.ok(!b.state.log.join('\n').includes(PW), 'password never appears in a URL'); assert.ok(!p.logs.join('\n').includes(PW), 'password never logged'); await p.close();
  });
  it('logging in before confirming gives a clear message and a working, rate-limited Resend button', async () => {
    const b = newBackend(); const u = b.addConfirmedUser('pending@example.test', PW); u.confirmed = false; const p = await session(b);
    await login(p, 'pending@example.test'); assert.match(p.url(), /login\.html/); assert.match(await txt(p, '#alert'), /confirm your email/i);
    await p.click('#alert button'); await until(p, () => document.querySelector('.toast')); assert.equal(b.emails('signup', 'pending@example.test').length, 1);
    assert.equal(await p.$eval('#alert button', (n) => n.disabled), true, 'cannot spam Resend'); assert.match(await txt(p, '#alert button'), /Resend in/); await p.close();
  });
  it('opening the confirmation link signs the person in, welcomes them once, and cleans the URL', async () => {
    const b = createBackend(); const p = await session(b); await go(p, 'register.html');
    await fill(p, '#display_name', 'Ada'); await fill(p, '#email', 'ada2@example.test'); await fill(p, '#password', PW); await fill(p, '#confirm', PW); await p.click('#agree');
    await p.click('#register-form [type=submit]'); await until(p, () => !document.getElementById('check-email').hidden);
    await p.goto(b.link('signup', 'ada2@example.test'), { waitUntil: 'networkidle0' }); await until(p, () => location.pathname.endsWith('index.html') || location.pathname === '/'); await sleep(700);
    assert.match(await txt(p, '.toast'), /Welcome to Orvya/); assert.ok(!p.url().includes('welcome'), 'welcome flag removed from the address'); assert.equal(await exists(p, '.account-menu'), true);
    assert.equal(await exists(p, '.site-header a[href="login.html"]'), false); assert.equal(b.state.users.get('ada2@example.test').confirmed, true); await p.close();
  });
  it('a used or invalid link tells the person what to do instead of failing silently', async () => {
    const b = createBackend(); const p = await session(b);
    await go(p, 'auth-callback.html?code=doesnotexist'); await sleep(600); assert.equal(await visible(p, '#actions'), true); assert.match(await txt(p, '#status'), /log in/i);
    await go(p, 'auth-callback.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'); assert.match(await txt(p, '#status'), /expired/); await p.close();
  });
});

describe('login, logout and sessions', () => {
  it('wrong password and unknown email give the SAME message (no account enumeration); the password field is cleared and refocused', async () => {
    const b = newBackend(); const p = await session(b); await login(p, EMAIL, 'WrongPass1'); const a = await txt(p, '#alert');
    await login(p, 'nobody@example.test', 'WrongPass1'); const c = await txt(p, '#alert');
    assert.equal(a, 'Email or password is incorrect.'); assert.equal(a, c); assert.equal(await p.$eval('#alert', (n) => n.getAttribute('role')), 'alert');
    assert.equal(await p.$eval('#password', (n) => n.value), ''); assert.equal(await p.evaluate(() => document.activeElement.id), 'password'); await p.close();
  });
  it('logging in works, header switches to the account menu, and logging out clears the stored session', async () => {
    const b = newBackend(); const p = await session(b); assert.equal(await exists(p, '.account-menu'), false);
    await go(p, 'index.html'); assert.equal(await exists(p, '.site-header a[href="login.html"]'), true); assert.equal(await exists(p, '.site-header a[href="register.html"]'), true);
    await login(p); assert.match(p.url(), /index\.html|\/$/); assert.equal(await exists(p, '.account-menu'), true);
    assert.equal(await exists(p, '.site-header a[href="login.html"]'), false); assert.equal(await exists(p, '.site-header a[aria-label="Notifications"]'), true);
    assert.ok((await authKeys(p)).length >= 1);
    await p.click('.account-menu [data-dropdown-toggle]'); await p.evaluate(() => [...document.querySelectorAll('.account-menu [role=menuitem]')].find((x) => x.textContent === 'Log out').click());
    await until(p, () => document.querySelector('.site-header a[href="login.html"]')); assert.match(await txt(p, '.toast'), /signed out/); assert.deepEqual(await authKeys(p), []); await p.close();
  });
  it('the session survives a page reload and a new tab without logging in again', async () => {
    const b = newBackend(); const p = await session(b); await login(p); const grants = b.count(/grant_type=password/);
    await p.reload({ waitUntil: 'networkidle0' }); await sleep(400); assert.equal(await exists(p, '.account-menu'), true);
    const p2 = await session(b, { keepStorage: true }); await go(p2, 'profile.html'); assert.equal(await txt(p2, '#p-name'), 'Test User'); assert.equal(b.count(/grant_type=password/), grants, 'no second login');
    await p2.close(); await p.close();
  });
  it('after login, ?next= returns the person to the page they wanted', async () => {
    const b = newBackend(); const p = await session(b); await login(p, EMAIL, PW, 'settings.html'); assert.match(p.url(), /settings\.html$/); assert.equal(await visible(p, '#main'), true); await p.close();
  });
  it('open redirects are blocked: hostile ?next= values always land on the home page of this site', async () => {
    for (const evil of ['https://evil.example/', '//evil.example/x.html', 'javascript:alert(1)', '/\\evil.example', 'http://localhost:9/x.html']) {
      const b = newBackend(); const p = await session(b); await login(p, EMAIL, PW, evil);
      const u = new URL(p.url()); assert.equal(u.origin, base, `stayed on our origin for ${evil}`); assert.match(u.pathname, /index\.html$|^\/$/, evil); await p.close();
    }
  });
  it('a logged-out visitor to a protected page is sent to log in with a message, then returned after logging in', async () => {
    const b = newBackend(); const p = await session(b); await go(p, 'settings.html');
    assert.match(p.url(), /login\.html\?reason=login_required&next=settings\.html/); assert.match(await txt(p, '#alert'), /log in to continue/i);
    await fill(p, '#email', EMAIL); await fill(p, '#password', PW); await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle0' }), p.click('#login-form [type=submit]')]); await sleep(400);
    assert.match(p.url(), /settings\.html$/); await p.close();
  });
  it('an already signed-in person is not shown the login or register forms', async () => {
    const b = newBackend(); const p = await session(b); await login(p); await go(p, 'login.html'); await sleep(500); assert.match(p.url(), /index\.html|\/$/);
    await go(p, 'register.html'); await sleep(500); assert.match(p.url(), /index\.html|\/$/); await p.close();
  });
  it('a session revoked on the server is detected on the next protected page: logged out with a clear message', async () => {
    const b = newBackend(); const p = await session(b); await login(p); b.revokeAllSessions(); await go(p, 'settings.html'); await sleep(600);
    assert.match(p.url(), /login\.html\?reason=expired/); assert.match(await txt(p, '#alert'), /session expired/i); assert.deepEqual(await authKeys(p), []); await p.close();
  });
  it('signing out in one tab signs out other open tabs of a protected page', async () => {
    const b = newBackend(); const a = await session(b); await login(a); await go(a, 'settings.html');
    const t = await session(b, { keepStorage: true }); await go(t, 'settings.html'); assert.match(t.url(), /settings\.html$/);
    await a.click('#logout'); await until(t, () => location.pathname.endsWith('login.html')); assert.match(t.url(), /reason=signed_out/); await a.close(); await t.close();
  });
  it('"Sign out everywhere" asks for confirmation, then ends every session (global scope)', async () => {
    const b = newBackend(); const p = await session(b); await login(p, EMAIL, PW, 'settings.html');
    await p.click('#logout-all'); await until(p, () => document.querySelector('dialog.modal[open]')); assert.equal(b.count(/scope=global/), 0, 'nothing happens before confirming');
    await p.evaluate(() => [...document.querySelectorAll('dialog.modal button')].find((x) => /Sign out everywhere/.test(x.textContent)).click());
    await until(p, () => location.pathname.endsWith('login.html')); assert.equal(b.count(/scope=global/), 1); await p.close();
  });
  it('double-clicking Log in sends one request only', async () => {
    const b = newBackend(); const p = await session(b); await go(p, 'login.html'); await fill(p, '#email', EMAIL); await fill(p, '#password', PW);
    await p.evaluate(() => { const x = document.querySelector('#login-form [type=submit]'); x.click(); x.click(); x.click(); }); await sleep(1500);
    assert.equal(b.count(/grant_type=password/), 1); await p.close();
  });
  it('a lost connection shows a friendly message and the form stays usable', async () => {
    const b = newBackend(); b.state.down = true; const p = await session(b); await login(p); assert.match(await txt(p, '#alert'), /could not reach Orvya/i);
    b.state.down = false; await fill(p, '#password', PW); await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle0' }), p.click('#login-form [type=submit]')]); assert.match(p.url(), /index\.html|\/$/); await p.close();
  });
  it('server rate limiting is explained, not shown as a raw error', async () => {
    const b = newBackend(); b.state.rateLimit = true; const p = await session(b); await login(p); assert.match(await txt(p, '#alert'), /Too many attempts/); await p.close();
  });
});

describe('password reset', () => {
  it('asks for an email, answers identically for known and unknown addresses, and only emails real accounts', async () => {
    const b = newBackend(); const p = await session(b); const texts = [];
    for (const email of ['nobody@example.test', EMAIL]) {
      await go(p, 'forgot-password.html'); await fill(p, '#email', email); await p.click('#forgot-form [type=submit]'); await until(p, () => !document.getElementById('sent').hidden); texts.push(await txt(p, '#sent'));
    }
    assert.equal(texts[0], texts[1]); assert.equal(b.emails('recovery').length, 1); assert.equal(b.emails('recovery')[0].to, EMAIL);
    assert.ok(b.state.log.some((l) => /redirect_to=.*reset-password\.html/.test(decodeURIComponent(l)))); await p.close();
  });
  it('validates the email and reports email rate limits', async () => {
    const b = newBackend(); const p = await session(b); await go(p, 'forgot-password.html'); await p.click('#forgot-form [type=submit]'); assert.equal(b.count(/recover/), 0);
    b.state.rateLimit = true; await fill(p, '#email', EMAIL); await p.click('#forgot-form [type=submit]'); await until(p, () => !document.getElementById('alert').hidden); assert.match(await txt(p, '#alert'), /Too many/); await p.close();
  });
  it('the emailed link opens the reset form; weak or mismatched passwords are refused; success forces a fresh login with the new password', async () => {
    const b = newBackend(); const p = await session(b); await go(p, 'forgot-password.html'); await fill(p, '#email', EMAIL); await p.click('#forgot-form [type=submit]'); await until(p, () => !document.getElementById('sent').hidden);
    const link = b.link('recovery', EMAIL); assert.ok(link); await p.goto(link, { waitUntil: 'networkidle0' }); await sleep(600); assert.equal(await visible(p, '#reset-form'), true);
    await fill(p, '#password', 'weak'); await fill(p, '#confirm', 'weak'); await p.click('#reset-form [type=submit]'); assert.match(await txt(p, '#password-error'), /needs/);
    await fill(p, '#password', 'Newpass123'); await fill(p, '#confirm', 'Newpass124'); await p.click('#reset-form [type=submit]'); assert.match(await txt(p, '#confirm-error'), /do not match/);
    await fill(p, '#confirm', 'Newpass123'); await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle0' }), p.click('#reset-form [type=submit]')]); await sleep(400);
    assert.match(p.url(), /login\.html\?reason=reset/); assert.match(await txt(p, '#alert'), /Password changed/); assert.deepEqual(await authKeys(p), [], 'recovery session is not left signed in');
    await login(p, EMAIL, PW); assert.match(await txt(p, '#alert'), /incorrect/, 'old password no longer works');
    await login(p, EMAIL, 'Newpass123'); assert.match(p.url(), /index\.html|\/$/); await p.close();
  });
  it('a reset page opened without a valid link, with a reused link, or while merely signed in does not allow changing the password', async () => {
    const b = newBackend(); let p = await session(b); await go(p, 'reset-password.html'); assert.equal(await visible(p, '#reset-invalid'), true); assert.equal(await visible(p, '#reset-form'), false);
    await go(p, 'forgot-password.html'); await fill(p, '#email', EMAIL); await p.click('#forgot-form [type=submit]'); await until(p, () => !document.getElementById('sent').hidden);
    const link = b.link('recovery', EMAIL); await p.goto(link, { waitUntil: 'networkidle0' }); await sleep(500); await p.evaluate(() => localStorage.clear());
    const p2 = await session(b); await p2.goto(link, { waitUntil: 'networkidle0' }); await sleep(600); assert.equal(await visible(p2, '#reset-invalid'), true, 'one-time link cannot be reused');
    await login(p2); await go(p2, 'reset-password.html'); assert.equal(await visible(p2, '#reset-invalid'), true, 'a normal session is not a reset link'); await p2.close(); await p.close();
  });
});

describe('profile, avatar and account settings', () => {
  it('settings shows the completion meter, validates before saving, saves only allowed fields, and updates the header', async () => {
    const b = newBackend(); const p = await session(b); await login(p, EMAIL, PW, 'settings.html');
    assert.equal(await p.$eval('#display_name', (n) => n.value), 'Test User'); assert.match(await txt(p, '#completion-text'), /20% complete/);
    await fill(p, '#username', 'Bad Name!'); await p.click('#profile-form [type=submit]'); await sleep(200); assert.match(await txt(p, '#username-error'), /3-30 characters/); assert.equal(b.count(/PATCH/), 0);
    await fill(p, '#username', '@Ada_T'); await fill(p, '#display_name', 'Ada T'); await fill(p, '#location', 'Makurdi'); await fill(p, '#bio', '<script>alert(1)</script>Hello <b>there</b>');
    await p.click('#profile-form [type=submit]'); await until(p, () => document.querySelector('.toast')); assert.match(await txt(p, '.toast'), /Profile saved/);
    assert.deepEqual(Object.keys(b.state.lastPatch).sort(), ['bio', 'display_name', 'headline', 'location', 'username'], 'only profile fields are ever sent');
    assert.equal(b.state.lastPatch.username, 'ada_t'); assert.match(await txt(p, '#completion-text'), /80% complete/);
    assert.match(await p.$eval('.account-menu [data-dropdown-toggle]', (n) => n.getAttribute('aria-label')), /Ada T/); await p.close();
  });
  it('a taken username is reported on the field; the public profile shows bio as plain text and no private data', async () => {
    const b = newBackend(); const other = b.addConfirmedUser('other@example.test', PW, 'Other'); b.state.profiles.get(other.id).username = 'taken';
    const p = await session(b); await login(p, EMAIL, PW, 'settings.html'); await fill(p, '#username', 'taken'); await p.click('#profile-form [type=submit]'); await until(p, () => document.getElementById('username-error'));
    assert.match(await txt(p, '#username-error'), /already taken/); assert.equal(await p.evaluate(() => document.activeElement.id), 'username');
    await fill(p, '#username', 'ada'); await fill(p, '#bio', '<script>alert(1)</script>Hello <b>there</b>'); await p.click('#profile-form [type=submit]'); await until(p, () => document.querySelector('.toast'));
    await go(p, 'profile.html?u=ada'); assert.equal(await exists(p, '#profile-root a[href="settings.html"]'), true, 'own profile shows Edit');
    const anon = await session(b); await go(anon, 'profile.html?u=ada'); assert.equal(await txt(anon, '#p-name'), 'Test User');   // (this helper clears shared storage, so it runs last)
    assert.equal(await anon.$$eval('#profile-root script, #profile-root b', (n) => n.length), 0); assert.match(await txt(anon, '#profile-root'), /<script>alert\(1\)<\/script>Hello <b>there<\/b>/);
    assert.equal(await exists(anon, '#profile-root a[href="settings.html"]'), false, 'visitors cannot see an Edit button'); assert.ok(!(await anon.content()).includes(EMAIL), 'email never on the page');
    assert.deepEqual(b.state.lastProfileSelect, ['id', 'display_name', 'username', 'avatar_url', 'bio', 'location', 'headline', 'created_at'], 'only public columns requested');
    await p.close(); await anon.close();
  });
  it('unknown or malformed profile links show Profile not found', async () => {
    const b = newBackend(); const p = await session(b);
    for (const q of ['?u=nobody', '?id=not-a-uuid', '?id=00000000-0000-0000-0000-000000000000']) { await go(p, `profile.html${q}`); assert.match(await txt(p, '#profile-root'), /Profile not found/, q); } await p.close();
  });
  it('avatar upload: rejects wrong types and oversize files before uploading; a valid image goes only to the person\'s own folder', async () => {
    const b = newBackend(); const p = await session(b); await login(p, EMAIL, PW, 'settings.html');
    const txtFile = join(dir, 'note.txt'); writeFileSync(txtFile, 'hello'); const big = join(dir, 'big.png'); writeFileSync(big, Buffer.concat([PNG_1PX, Buffer.alloc(6 * 1024 * 1024)])); const ok = join(dir, 'me.png'); writeFileSync(ok, PNG_1PX);
    const input = await p.$('#avatar-file');
    await input.uploadFile(txtFile); await sleep(200); assert.match(await txt(p, '#avatar-file ~ .field__error, #avatar-file-error'), /JPEG, PNG or WebP/);
    await input.uploadFile(big); await sleep(200); assert.match(await txt(p, '#avatar-file-error'), /smaller than 5 MB/); assert.equal(b.state.uploads.length, 0);
    await input.uploadFile(ok); await until(p, () => document.querySelector('#avatar-preview img')); await p.click('#avatar-form [type=submit]'); await until(p, () => document.querySelector('.toast'));
    assert.equal(b.state.uploads.length, 1); const uid = [...b.state.users.values()].find((u) => u.email === EMAIL).id; assert.match(b.state.uploads[0].file, new RegExp(`^${uid}/avatar-\\d+\\.webp$`));
    assert.ok(b.state.profiles.get(uid).avatar_url.startsWith(`${TEST_URL}/storage/v1/object/public/avatars/${uid}/`)); assert.match(await txt(p, '.toast'), /photo updated/); await p.close();
  });
  it('changing the password validates first, refuses re-use of the same password, and keeps the person signed in', async () => {
    const b = newBackend(); const p = await session(b); await login(p, EMAIL, PW, 'settings.html');
    await fill(p, '#new-password', 'weak'); await fill(p, '#confirm-password', 'weak'); await p.click('#password-form [type=submit]'); await sleep(200); assert.match(await txt(p, '#new-password-error'), /needs/);
    await fill(p, '#new-password', PW); await fill(p, '#confirm-password', PW); await p.click('#password-form [type=submit]'); await until(p, () => document.getElementById('new-password-error')); assert.match(await txt(p, '#new-password-error'), /not used|before/i);
    await fill(p, '#new-password', 'Brandnew123'); await fill(p, '#confirm-password', 'Brandnew123'); await p.click('#password-form [type=submit]'); await until(p, () => document.querySelector('.toast'));
    assert.match(await txt(p, '.toast'), /Password changed/); assert.equal(await exists(p, '.account-menu'), true); await p.close();
  });
  it('a restricted (suspended) account sees a clear banner and cannot change its profile, with an explanation', async () => {
    const b = newBackend(); b.restrict(EMAIL, 'Repeated spam'); const p = await session(b); await login(p, EMAIL, PW, 'settings.html');
    assert.equal(await visible(p, '.site-alert'), true); assert.match(await txt(p, '.site-alert'), /restricted.*Repeated spam/);
    await fill(p, '#bio', 'trying anyway'); await p.click('#profile-form [type=submit]'); await until(p, () => document.querySelector('.toast')); assert.match(await txt(p, '.toast'), /restricted/);
    await p.close();
  });
});

describe('quality of the account pages', () => {
  it('every form control on every account page has a programmatic label; error fields expose aria-invalid + aria-describedby', async () => {
    const b = newBackend(); const p = await session(b);
    for (const page of ['login.html', 'register.html', 'forgot-password.html']) {
      await go(p, page); const bad = await p.$$eval('input:not([type=checkbox]):not([type=hidden]), input[type=checkbox], textarea, select', (n) => n.filter((x) => !(x.labels?.length || x.getAttribute('aria-label'))).map((x) => x.id)); assert.deepEqual(bad, [], page);
    }
    await go(p, 'login.html'); await p.click('#login-form [type=submit]'); await sleep(200);
    assert.equal(await p.$eval('#email', (n) => n.getAttribute('aria-describedby')), 'email-error'); assert.ok(await exists(p, '#email-error')); await p.close();
  });
  it('keyboard: Tab order is email, password, show/hide, submit; Enter submits; show/hide toggles with aria-pressed', async () => {
    const b = newBackend(); const p = await session(b); await go(p, 'login.html'); await p.focus('#email'); const order = [];
    for (let i = 0; i < 3; i++) { await p.keyboard.press('Tab'); order.push(await p.evaluate(() => document.activeElement.id || document.activeElement.dataset.passwordToggle || document.activeElement.type)); }
    assert.deepEqual(order, ['password', 'password', 'submit']);
    await p.focus('[data-password-toggle]'); await p.keyboard.press('Enter'); assert.equal(await p.$eval('#password', (n) => n.type), 'text'); assert.equal(await p.$eval('[data-password-toggle]', (n) => n.getAttribute('aria-pressed')), 'true');
    await fill(p, '#email', EMAIL); await fill(p, '#password', PW); await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle0' }), p.keyboard.press('Enter')]); assert.match(p.url(), /index\.html|\/$/); await p.close();
  });
  it('no secrets leak: console output and URLs never contain passwords; storage holds only the auth session and the theme', async () => {
    const b = newBackend(); const p = await session(b); await login(p); await go(p, 'settings.html');
    assert.ok(!p.logs.join('\n').includes(PW)); assert.ok(!b.state.log.join('\n').includes(PW));
    const keys = await p.evaluate(() => Object.keys(localStorage)); assert.ok(keys.every((k) => k.startsWith('orvya-auth') || k === 'orvya-theme'), keys.join(','));
    assert.equal(await p.evaluate(() => Object.keys(sessionStorage).length), 0); await p.close();
  });
  it('phone layout (360px and 390px): signed-in header and account pages never overflow; the drawer shows account links', async () => {
    for (const w of [360, 390]) {
      const b = newBackend(); const p = await session(b, { w, h: 844 }); await login(p);
      for (const page of ['settings.html', 'profile.html', 'index.html']) {
        await go(p, page); const o = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })); assert.ok(o.sw <= o.cw, `${page} @${w}: ${JSON.stringify(o)}`);
      }
      await go(p, 'settings.html'); await p.click('.site-header [aria-label="Open menu"]'); await until(p, () => document.querySelector('dialog.drawer[open]'));
      assert.deepEqual(await p.$$eval('#drawer-account > *', (n) => n.map((x) => x.textContent.trim())), ['View profile', 'Settings', 'Log out']); await p.close();
    }
  });
});
