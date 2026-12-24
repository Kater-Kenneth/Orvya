import test from 'node:test';
import assert from 'node:assert/strict';
import { required, email, minLength, maxLength, httpUrl, isHttpUrl, isSafeUrl, passwordIssues, password, validate } from '../js/validation.js';

test('required rejects empty, whitespace, null; accepts text', () => {
  const r = required('Name');
  assert.match(r(''), /required/); assert.match(r('   '), /required/); assert.match(r(null), /required/); assert.equal(r('Ada'), null);
});
test('email accepts valid, rejects malformed', () => {
  const e = email();
  assert.equal(e('a@b.co'), null);
  for (const bad of ['a', 'a@b', '@b.com', 'a b@c.com', 'a@b.c']) assert.ok(e(bad), bad);
});
test('length validators', () => {
  assert.ok(minLength(3)('ab')); assert.equal(minLength(3)('abc'), null); assert.equal(minLength(3)(''), null); // empty handled by required
  assert.ok(maxLength(3)('abcd')); assert.equal(maxLength(3)('abc'), null);
});
test('isHttpUrl allows only absolute http(s)', () => {
  assert.ok(isHttpUrl('https://tidefitech.com')); assert.ok(isHttpUrl('http://x.org/a?b=1'));
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://x.org', '//evil.com', 'example.com', '']) assert.equal(isHttpUrl(bad), false, bad);
  assert.equal(httpUrl()('javascript:alert(1)') !== null, true);
});
test('isSafeUrl blocks script-capable schemes, allows normal ones', () => {
  for (const ok of ['https://a.com', '/relative/path', 'page.html', '#top', 'mailto:a@b.com', 'tel:+2348000000000']) assert.equal(isSafeUrl(ok), true, ok);
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html;base64,AAA', 'vbscript:x', 'blob:https://a.com/x']) assert.equal(isSafeUrl(bad), false, bad);
});
test('password rules', () => {
  assert.equal(passwordIssues('Abcdefg1').length, 0);
  assert.ok(passwordIssues('abc').length >= 3); assert.ok(passwordIssues('abcdefgh1').includes('an uppercase letter'));
  assert.equal(password()('Abcdefg1'), null); assert.match(password()('short'), /Password needs/);
});
test('validate returns first error per field and overall validity', () => {
  const rules = { email: [required('Email'), email()], name: [required('Name')] };
  const bad = validate({ email: 'nope', name: '' }, rules);
  assert.equal(bad.valid, false); assert.match(bad.errors.email, /valid email/); assert.match(bad.errors.name, /required/);
  assert.equal(validate({ email: 'a@b.com', name: 'Ada' }, rules).valid, true);
});
