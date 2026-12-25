import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OPPORTUNITY_CATEGORIES,
  opportunityCategoryLabel,
  opportunityDateForInput,
  opportunityDateLabel,
  opportunityDateToIso,
  validateOpportunity,
} from '../js/opportunities-utils.js';

const now = new Date('2026-01-01T10:00:00Z');
const valid = {
  provider: 'Example Organisation',
  title: 'Junior developer',
  description: 'A paid entry-level software role based in Makurdi.',
  category: 'job',
  application_url: 'https://example.test/apply',
  deadline: '2026-02-01',
  expires_at: '2026-02-10',
};

test('opportunity categories match the supported listing types', () => {
  assert.deepEqual(OPPORTUNITY_CATEGORIES.map(([id]) => id), [
    'job', 'internship', 'scholarship', 'grant', 'training', 'freelance',
    'apprenticeship', 'competition', 'call_for_applications', 'other',
  ]);
  assert.equal(opportunityCategoryLabel('scholarship'), 'Scholarships');
  assert.equal(opportunityCategoryLabel('unknown'), 'Other');
});

test('validates required fields, application route, date order and safe URLs', () => {
  assert.deepEqual(validateOpportunity(valid, { now }).errors, {});
  assert.equal(validateOpportunity({ ...valid, application_url: 'javascript:alert(1)' }, { now }).errors.application_url,
    'Use a valid public http:// or https:// application link.');
  assert.match(validateOpportunity({ ...valid, application_url: '', application_instructions: '' }, { now }).errors.application_instructions, /link or tell applicants/);
  assert.match(validateOpportunity({ ...valid, deadline: '2025-12-31' }, { now }).errors.deadline, /past/);
  assert.match(validateOpportunity({ ...valid, expires_at: '2026-01-31' }, { now }).errors.expires_at, /before the application deadline/);
});

test('date helpers handle missing and valid values', () => {
  assert.equal(opportunityDateForInput(null), '');
  const iso = opportunityDateToIso('2026-02-01');
  assert.equal(opportunityDateForInput(iso), '2026-02-01');
  assert.equal(new Date(iso).getHours(), 23);
  assert.equal(opportunityDateToIso('not-a-date'), null);
  assert.match(opportunityDateLabel('2026-02-01T23:59:59.000Z'), /2026/);
});
