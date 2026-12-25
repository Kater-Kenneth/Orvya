import { isHttpUrl } from './validation.js';

export const OPPORTUNITY_CATEGORIES = [
  ['job', 'Jobs'],
  ['internship', 'Internships'],
  ['scholarship', 'Scholarships'],
  ['grant', 'Grants'],
  ['training', 'Training'],
  ['freelance', 'Freelance'],
  ['apprenticeship', 'Apprenticeships'],
  ['competition', 'Competitions'],
  ['call_for_applications', 'Calls for applications'],
  ['other', 'Other'],
];

const categoryIds = new Set(OPPORTUNITY_CATEGORIES.map(([id]) => id));
const arrangements = new Set(['onsite', 'remote', 'hybrid']);
const clean = (value) => String(value ?? '').trim();

function validDate(value) {
  const text = clean(value);
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00`);
  const [year, month, day] = text.split('-').map(Number);
  return Number.isNaN(date.valueOf()) || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day ? null : date;
}

export function validateOpportunity(values, { now = new Date() } = {}) {
  const errors = {};
  const provider = clean(values.provider);
  const title = clean(values.title);
  const description = clean(values.description);
  const qualifications = clean(values.qualifications);
  const location = clean(values.location);
  const url = clean(values.application_url);
  const instructions = clean(values.application_instructions);

  if (provider.length < 2 || provider.length > 120) errors.provider = 'Provider must be 2 to 120 characters.';
  if (title.length < 3 || title.length > 150) errors.title = 'Title must be 3 to 150 characters.';
  if (description.length < 10 || description.length > 5000) errors.description = 'Description must be 10 to 5,000 characters.';
  if (qualifications.length > 2000) errors.qualifications = 'Qualifications must be at most 2,000 characters.';
  if (!categoryIds.has(values.category)) errors.category = 'Choose a valid opportunity type.';
  if (location.length > 150) errors.location = 'Location must be at most 150 characters.';
  if (values.work_arrangement && !arrangements.has(values.work_arrangement)) errors.work_arrangement = 'Choose a valid work arrangement.';
  if (url && (!isHttpUrl(url) || !['http:', 'https:'].includes(new URL(url).protocol) || new URL(url).username || new URL(url).password)) {
    errors.application_url = 'Use a valid public http:// or https:// application link.';
  }
  if (instructions.length > 1000) errors.application_instructions = 'Application instructions must be at most 1,000 characters.';
  if (!url && !instructions) errors.application_instructions = 'Add an application link or tell applicants how to apply.';

  const deadline = validDate(values.deadline);
  const expiresAt = validDate(values.expires_at);
  if (values.deadline && !deadline) errors.deadline = 'Enter a valid deadline.';
  else if (deadline && deadline < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
    errors.deadline = 'The application deadline cannot be in the past.';
  }
  if (values.expires_at && !expiresAt) errors.expires_at = 'Enter a valid listing expiry date.';
  else if (deadline && expiresAt && expiresAt < deadline) errors.expires_at = 'Listing expiry cannot be before the application deadline.';

  return { valid: Object.keys(errors).length === 0, errors };
}

export function opportunityCategoryLabel(id) {
  return OPPORTUNITY_CATEGORIES.find(([value]) => value === id)?.[1] || 'Other';
}

export function opportunityDateForInput(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? ''
    : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function opportunityDateLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? ''
    : new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(date);
}

export function opportunityDateToIso(value) {
  const date = validDate(value);
  return date ? new Date(`${clean(value)}T23:59:59`).toISOString() : null;
}
