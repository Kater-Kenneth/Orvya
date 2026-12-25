import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_REJECTION_CONFIDENCE,
  AI_REVIEW_POLICY_VERSION,
  decideAiOpportunityReview,
  normalizeAiReview,
} from '../supabase/functions/review-opportunity/review-utils.js';

test('AI rejects only explicit violations with strong confidence and an allowed reason', () => {
  const review = normalizeAiReview({
    clear_violation: true,
    confidence: 0.99,
    reason_codes: ['applicant_fee'],
  });
  assert.equal(decideAiOpportunityReview(review), 'rejected');
  assert.equal(AI_REJECTION_CONFIDENCE, 0.95);
});

test('ambiguous and low-confidence cases publish under the chosen policy', () => {
  assert.equal(decideAiOpportunityReview(normalizeAiReview({
    clear_violation: false, confidence: 0.2, reason_codes: ['obvious_scam'],
  })), 'published');
  assert.equal(decideAiOpportunityReview(normalizeAiReview({
    clear_violation: true, confidence: 0.94, reason_codes: ['obvious_scam'],
  })), 'published');
});

test('rejects malformed or unknown model reason codes instead of publishing them blindly', () => {
  assert.throws(() => normalizeAiReview({ clear_violation: true, confidence: 1, reason_codes: ['unlisted'] }));
  assert.throws(() => normalizeAiReview({ clear_violation: true, confidence: 2, reason_codes: [] }));
  assert.throws(() => normalizeAiReview(null));
});

test('AI policy has an explicit version for audit history', () => {
  assert.equal(AI_REVIEW_POLICY_VERSION, 'opportunity-screen-v1');
});
