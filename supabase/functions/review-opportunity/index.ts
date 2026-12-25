import {
  AI_REVIEW_POLICY_VERSION,
  decideAiOpportunityReview,
  normalizeAiReview,
} from './review-utils.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPENAI_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    clear_violation: { type: 'boolean' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    reason_codes: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'string',
        enum: ['applicant_fee', 'phishing_or_malware', 'impersonation', 'explicit_discrimination', 'obvious_scam', 'unrelated_or_fake'],
      },
    },
  },
  required: ['clear_violation', 'confidence', 'reason_codes'],
};

const SYSTEM_PROMPT = `You screen public opportunity listings for clear policy violations using only the supplied fields.
Do not browse or open links. Do not claim that a provider or job is independently verified. An absent credential or an unfamiliar provider is not evidence of wrongdoing.
Only set clear_violation=true when the submitted content itself contains explicit, compelling evidence of a serious violation: applicant fees/suspicious payments, phishing or malware, impersonation, explicit unlawful discrimination, an obvious scam, or a clearly fake/unrelated listing.
Ambiguity is not a violation. If the evidence is uncertain, set clear_violation=false; the platform will publish that listing under its chosen policy.
Use reason_codes only for evidence directly present in the submitted fields. confidence must reflect confidence that a clear violation is explicitly evidenced, not general suspicion.`;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function serviceHeaders(serviceKey) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };
}

async function serviceRpc(url, serviceKey, name, body) {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: serviceHeaders(serviceKey),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Database review step failed: ${name}`);
  return response.json();
}

async function openAiReview(apiKey, model, listing) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      model,
      temperature: 0,
      max_completion_tokens: 300,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'opportunity_screen', strict: true, schema: OPENAI_SCHEMA },
      },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(listing) },
      ],
    }),
  });
  if (!response.ok) throw new Error('OpenAI review request failed.');
  const result = await response.json();
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('OpenAI returned no structured review.');
  return normalizeAiReview(JSON.parse(content));
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const openAiKey = Deno.env.get('OPENAI_API_KEY');
  const model = Deno.env.get('OPENAI_MODEL') || 'gpt-4.1-mini';
  if (!supabaseUrl || !anonKey || !serviceKey || !openAiKey) {
    return jsonResponse(503, { error: 'Automated review is not configured; the submission remains pending.' });
  }

  const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse(401, { error: 'Sign in to request an opportunity review.' });

  let opportunityId;
  try {
    const body = await request.json();
    opportunityId = body?.opportunityId;
  } catch {
    return jsonResponse(400, { error: 'Invalid request.' });
  }
  if (typeof opportunityId !== 'string' || !UUID.test(opportunityId)) {
    return jsonResponse(400, { error: 'Invalid opportunity id.' });
  }

  try {
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
    });
    if (!userResponse.ok) return jsonResponse(401, { error: 'Sign in to request an opportunity review.' });
    const user = await userResponse.json();
    if (!UUID.test(user?.id || '')) return jsonResponse(401, { error: 'Sign in to request an opportunity review.' });

    const listingResponse = await fetch(
      `${supabaseUrl}/rest/v1/opportunities?id=eq.${opportunityId}&select=id,creator_id,provider,title,description,qualifications,category,location,work_arrangement,application_url,application_instructions,deadline,expires_at,publication_status,updated_at`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` } },
    );
    if (!listingResponse.ok) return jsonResponse(503, { error: 'Could not load the submission; it remains pending.' });
    const rows = await listingResponse.json();
    const row = rows.find((item) => item.creator_id === user.id);
    if (!row) return jsonResponse(404, { error: 'Opportunity not found.' });
    if (row.publication_status !== 'pending') {
      return jsonResponse(409, { status: row.publication_status, message: 'This submission is no longer awaiting automatic review.' });
    }

    const listing = {
      provider: row.provider,
      title: row.title,
      description: row.description,
      qualifications: row.qualifications,
      category: row.category,
      location: row.location,
      work_arrangement: row.work_arrangement,
      application_url: row.application_url,
      application_instructions: row.application_instructions,
      deadline: row.deadline,
      expires_at: row.expires_at,
    };
    const canonical = JSON.stringify(listing);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    const contentHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const claimArgs = {
      p_opportunity_id: opportunityId,
      p_creator_id: user.id,
      p_content_hash: contentHash,
      p_expected_updated_at: row.updated_at,
      p_model: model,
      p_policy_version: AI_REVIEW_POLICY_VERSION,
    };
    const claims = await serviceRpc(supabaseUrl, serviceKey, 'claim_ai_opportunity_review', claimArgs);
    const claim = Array.isArray(claims) ? claims[0] : null;
    if (!claim) return jsonResponse(503, { status: 'pending', message: 'Automatic review could not start; the listing remains pending.' });
    if (!claim.claimed) {
      if (claim.review_state === 'completed') {
        return jsonResponse(200, { status: claim.decision, reasonCodes: claim.reason_codes, confidence: claim.confidence });
      }
      if (claim.review_state === 'processing') {
        return jsonResponse(202, { status: 'pending', message: 'Automatic review is already running.' });
      }
      if (claim.review_state === 'rate_limited' || claim.review_state === 'retry_limit') {
        return jsonResponse(429, { status: 'pending', message: 'Automatic review reached its retry limit; the listing remains pending for moderator review.' });
      }
      return jsonResponse(409, { status: 'pending', message: 'The listing changed or is not eligible for automatic review.' });
    }

    let review;
    try {
      review = await openAiReview(openAiKey, model, listing);
    } catch {
      await serviceRpc(supabaseUrl, serviceKey, 'fail_ai_opportunity_review', {
        p_opportunity_id: opportunityId,
        p_content_hash: contentHash,
        p_status_message: 'Automatic review could not complete; the listing remains pending.',
      });
      return jsonResponse(503, { status: 'pending', message: 'Automatic review is temporarily unavailable; the listing remains pending.' });
    }

    const decision = decideAiOpportunityReview(review);
    const statusMessage = decision === 'rejected'
      ? 'Automated screening found a clear policy violation.'
      : 'No clear policy violation was identified in the submitted listing.';
    const result = await serviceRpc(supabaseUrl, serviceKey, 'complete_ai_opportunity_review', {
      p_opportunity_id: opportunityId,
      p_creator_id: user.id,
      p_content_hash: contentHash,
      p_expected_updated_at: row.updated_at,
      p_decision: decision,
      p_confidence: review.confidence,
      p_reason_codes: review.reasonCodes,
      p_status_message: statusMessage,
    });
    const finalStatus = typeof result === 'string' ? result : result?.[0];
    if (!['published', 'rejected'].includes(finalStatus)) {
      return jsonResponse(409, { status: 'pending', message: 'The listing changed during review and remains pending.' });
    }
    return jsonResponse(200, {
      status: finalStatus,
      reasonCodes: review.reasonCodes,
      confidence: review.confidence,
      message: finalStatus === 'published'
        ? 'No clear violation was found; the listing is published. Provider details were not independently verified.'
        : statusMessage,
    });
  } catch {
    return jsonResponse(503, { status: 'pending', message: 'Automatic review could not complete; the listing remains pending.' });
  }
});
