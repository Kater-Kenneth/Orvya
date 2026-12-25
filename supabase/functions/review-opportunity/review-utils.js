export const AI_REVIEW_POLICY_VERSION = 'opportunity-screen-v1';
export const AI_REJECTION_CONFIDENCE = 0.95;

export const AI_REVIEW_REASON_CODES = [
  'applicant_fee',
  'phishing_or_malware',
  'impersonation',
  'explicit_discrimination',
  'obvious_scam',
  'unrelated_or_fake',
];

export function normalizeAiReview(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || typeof value.clear_violation !== 'boolean'
    || typeof value.confidence !== 'number'
    || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1
    || !Array.isArray(value.reason_codes) || value.reason_codes.length > 8
    || value.reason_codes.some((code) => !AI_REVIEW_REASON_CODES.includes(code))) {
    throw new Error('Invalid structured AI review.');
  }
  return {
    clearViolation: value.clear_violation,
    confidence: Math.round(value.confidence * 1000) / 1000,
    reasonCodes: [...new Set(value.reason_codes)],
  };
}

export function decideAiOpportunityReview(review) {
  return review.clearViolation
    && review.confidence >= AI_REJECTION_CONFIDENCE
    && review.reasonCodes.length > 0
    ? 'rejected'
    : 'published';
}

export function aiReviewReasonLabel(code) {
  return ({
    applicant_fee: 'The listing asks applicants for fees or suspicious payments.',
    phishing_or_malware: 'The application link appears to lead to phishing or malware.',
    impersonation: 'The listing contains clear signs of impersonation.',
    explicit_discrimination: 'The listing explicitly excludes applicants unlawfully.',
    obvious_scam: 'The listing contains clear scam indicators.',
    unrelated_or_fake: 'The listing is clearly fake or unrelated to an opportunity.',
  })[code] || 'The listing needs changes before it can be published.';
}
