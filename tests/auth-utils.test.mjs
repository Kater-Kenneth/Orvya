import test from 'node:test';
import assert from 'node:assert/strict';
import { safeNext, explainAuthError, parseAuthRedirectError, normaliseUsername, normaliseEmail, profileCompletion, USERNAME_RULE } from '../js/auth-utils.js';

test('safeNext keeps genuine same-site pages', () => {
  for (const ok of ['settings.html', 'profile.html?u=ada', 'opportunities.html?category=job&page=2', 'settings.html#password', 'community.html?x=1#top'])
    assert.equal(safeNext(ok), ok);
});
test('safeNext blocks open redirects and script URLs', () => {
  const evil = ['https://evil.example', 'http://evil.example/x.html', '//evil.example/a.html', '/\\evil.example', '\\\\evil.example', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)',
    'data:text/html,hi', ' settings.html', 'settings.html ', '../secret.html', '/settings.html', 'a/b.html', 'settings.html?x=<script>', 'settings.html%2f..%2f',
    'evil.example', 'https:evil.example', 'settings.html\n', '', null, undefined, 42, {}, 'a'.repeat(300) + '.html', 'ａｄｍｉｎ.html'];
  for (const bad of evil) assert.equal(safeNext(bad), 'index.html', `should reject ${JSON.stringify(bad)}`);
  assert.equal(safeNext('//x', 'login.html'), 'login.html');
});
test('explainAuthError maps known codes to friendly text and never leaks raw server messages', () => {
  assert.match(explainAuthError({ code: 'invalid_credentials', message: 'Invalid login credentials' }).message, /Email or password is incorrect/);
  assert.match(explainAuthError({ code: 'email_not_confirmed' }).message, /confirm your email/i);
  const rl = explainAuthError({ code: 'over_email_send_rate_limit' }); assert.equal(rl.retryable, true);
  const raw = explainAuthError({ code: 'some_new_code', message: 'pg internal: relation "auth.users" 10.0.0.5' });
  assert.ok(!raw.message.includes('relation') && !raw.message.includes('10.0.0.5'));
});
test('explainAuthError recognises lost sessions, network problems, rate limits and server faults', () => {
  for (const code of ['session_expired', 'refresh_token_not_found', 'bad_jwt', 'user_not_found']) assert.equal(explainAuthError({ code }).sessionLost, true, code);
  assert.equal(explainAuthError({ status: 401 }).sessionLost, true);
  assert.equal(explainAuthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }).code, 'network');
  assert.equal(explainAuthError({ status: 429 }).retryable, true);
  assert.equal(explainAuthError({ status: 503 }).code, 'server');
  assert.equal(explainAuthError(null).message, '');
});
test('parseAuthRedirectError reads Supabase redirect errors from hash or query', () => {
  assert.match(parseAuthRedirectError('auth-callback.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid').message, /expired/);
  assert.match(parseAuthRedirectError('auth-callback.html?error_code=otp_expired').message, /expired/);
  assert.equal(parseAuthRedirectError('auth-callback.html?code=abc'), null);
});
test('username and email normalisation; username rule', () => {
  assert.equal(normaliseUsername('  @Ada_T '), 'ada_t'); assert.equal(normaliseEmail('  Ada@Example.COM '), 'ada@example.com');
  for (const ok of ['abc', 'ada_t', 'a1b2c3', 'x'.repeat(30)]) assert.ok(USERNAME_RULE.test(ok), ok);
  for (const bad of ['ab', 'Ada', 'ada t', 'ada-t', 'x'.repeat(31), '', 'ada@t', 'ada.t']) assert.ok(!USERNAME_RULE.test(bad), bad);
});
test('profileCompletion ignores the placeholder name and lists what is missing', () => {
  assert.equal(profileCompletion({ display_name: 'New member' }).percent, 0);
  const half = profileCompletion({ display_name: 'Ada', username: 'ada', avatar_url: null, bio: ' ', location: '' });
  assert.equal(half.percent, 40); assert.deepEqual(half.missing, ['a profile photo', 'a short bio', 'your location']);
  assert.equal(profileCompletion({ display_name: 'Ada', username: 'ada', avatar_url: 'https://x/y.png', bio: 'Hi', location: 'Makurdi' }).percent, 100);
  assert.equal(profileCompletion(null).percent, 0);
});
