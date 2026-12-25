import { getClient } from '../supabase.js';

const COLUMNS = 'id, creator_id, provider, title, description, qualifications, category, location, work_arrangement, application_url, application_instructions, deadline, expires_at, verification_status, publication_status, published_at, ai_reviewed_at, human_review_requested_at, created_at, creator:profiles!opportunities_creator_id_fkey(id, display_name, username)';

function client() {
  const sb = getClient();
  if (!sb) {
    const error = new Error('Opportunities are not connected to Supabase yet.');
    error.code = 'unconfigured';
    throw error;
  }
  return sb;
}

async function getUserId(sb) {
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session?.user?.id || null;
}

export async function fetchOpportunityPage({
  query = '',
  category = '',
  location = '',
  workArrangement = '',
  sort = 'recent',
  page = 1,
  pageSize = 12,
  userId = null,
} = {}) {
  const sb = client();
  if (!userId) userId = await getUserId(sb);
  const size = Math.max(1, Math.min(39, Number(pageSize) || 12));
  const { data: result, error } = await sb.rpc('opportunity_feed_page', {
    p_query: String(query).trim() || null,
    p_category: category || null,
    p_location: String(location).trim() || null,
    p_work_arrangement: workArrangement || null,
    p_sort: sort === 'deadline' ? 'deadline' : 'recent',
    p_page: Math.max(1, Number(page) || 1),
    p_page_size: size + 1,
  });
  if (error) throw error;
  const rows = result || [];
  const hasMore = rows.length > size;
  const pageRows = rows.slice(0, size);
  const ids = pageRows.map((row) => row.id);
  if (!ids.length) return { items: [], hasMore };

  const queries = [
    sb.from('opportunities').select(COLUMNS).in('id', ids),
  ];
  if (userId) queries.push(sb.from('saved_items').select('item_id').eq('user_id', userId).eq('item_type', 'opportunity').in('item_id', ids));
  const [opportunities, saved] = await Promise.all(queries);
  if (opportunities.error) throw opportunities.error;
  if (saved?.error) throw saved.error;
  const byId = new Map((opportunities.data || []).map((item) => [item.id, item]));
  const savedIds = new Set((saved?.data || []).map((item) => item.item_id));
  return {
    items: ids.map((id) => byId.get(id)).filter(Boolean).map((item) => ({
      ...item,
      saved: savedIds.has(item.id),
      isOwn: item.creator_id === userId,
    })),
    hasMore,
  };
}

export async function fetchMyOpportunities(userId) {
  const sb = client();
  const { data, error } = await sb.from('opportunities')
    .select(COLUMNS)
    .eq('creator_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const items = data || [];
  if (!items.length) return items;
  const { data: reviews, error: reviewError } = await sb.from('opportunity_ai_reviews')
    .select('opportunity_id, state, decision, confidence, reason_codes, status_message, model, policy_version, attempted_at')
    .in('opportunity_id', items.map((item) => item.id))
    .order('attempted_at', { ascending: false });
  if (reviewError) throw reviewError;
  const latest = new Map();
  for (const review of reviews || []) if (!latest.has(review.opportunity_id)) latest.set(review.opportunity_id, review);
  return items.map((item) => ({ ...item, latestAiReview: latest.get(item.id) || null }));
}

export async function currentUserCanReviewOpportunities() {
  const sb = client();
  const { data, error } = await sb.rpc('current_user_can_review_opportunities');
  if (error) throw error;
  return data === true;
}

export async function fetchOpportunityReviewQueue() {
  const sb = client();
  const { data, error } = await sb.from('opportunities')
    .select(COLUMNS)
    .eq('publication_status', 'pending')
    .order('created_at', { ascending: true })
    .limit(50);
  if (error) throw error;
  const items = data || [];
  if (!items.length) return items;
  const { data: reviews, error: reviewError } = await sb.from('opportunity_ai_reviews')
    .select('opportunity_id, state, decision, reason_codes, status_message, attempted_at')
    .in('opportunity_id', items.map((item) => item.id))
    .order('attempted_at', { ascending: false });
  if (reviewError) throw reviewError;
  const latest = new Map();
  for (const review of reviews || []) if (!latest.has(review.opportunity_id)) latest.set(review.opportunity_id, review);
  return items.map((item) => ({ ...item, latestAiReview: latest.get(item.id) || null }));
}

export async function moderateOpportunity(id, status, reason = null) {
  const sb = client();
  const { error } = await sb.rpc('moderate_set_status', {
    p_table: 'opportunities',
    p_id: id,
    p_status: status,
    p_reason: reason,
  });
  if (error) throw error;
}

async function requestAiReview(sb, opportunityId) {
  try {
    const { data, error } = await sb.functions.invoke('review-opportunity', {
      body: { opportunityId },
    });
    if (error || !data) {
      return {
        status: 'pending',
        state: 'failed',
        message: 'Automatic review is unavailable; the listing remains pending for moderator review.',
      };
    }
    return data;
  } catch {
    return {
      status: 'pending',
      state: 'failed',
      message: 'Automatic review is unavailable; the listing remains pending for moderator review.',
    };
  }
}

async function requireUser(sb) {
  const { data, error } = await sb.auth.getUser();
  if (error) throw error;
  if (!data.user) {
    const authError = new Error('Sign in to submit an opportunity.');
    authError.code = 'auth_required';
    throw authError;
  }
  return data.user;
}

function writeFields(values) {
  return {
    provider: values.provider.trim(),
    title: values.title.trim(),
    description: values.description.trim(),
    qualifications: values.qualifications.trim() || null,
    category: values.category,
    location: values.location.trim() || null,
    work_arrangement: values.work_arrangement || null,
    application_url: values.application_url.trim() || null,
    application_instructions: values.application_instructions.trim() || null,
    deadline: values.deadline || null,
    expires_at: values.expires_at || null,
  };
}

export async function createOpportunity(values) {
  const sb = client();
  await requireUser(sb);
  const { data, error } = await sb.from('opportunities')
    .insert(writeFields(values))
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return { opportunity: data, aiReview: await requestAiReview(sb, data.id) };
}

export async function updateOpportunity(id, values) {
  const sb = client();
  await requireUser(sb);
  const { data, error } = await sb.from('opportunities')
    .update(writeFields(values))
    .eq('id', id)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    const notFound = new Error('This opportunity could not be found or is no longer editable.');
    notFound.code = 'not_found';
    throw notFound;
  }
  return { opportunity: data, aiReview: await requestAiReview(sb, data.id) };
}

export async function retryOpportunityAiReview(id) {
  const sb = client();
  await requireUser(sb);
  return requestAiReview(sb, id);
}

export async function requestHumanOpportunityReview(id) {
  const sb = client();
  await requireUser(sb);
  const { error } = await sb.rpc('request_human_opportunity_review', { p_opportunity_id: id });
  if (error) throw error;
}

export async function deleteOpportunity(id) {
  const sb = client();
  await requireUser(sb);
  const { data, error } = await sb.from('opportunities').delete().eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!data) {
    const notFound = new Error('This opportunity could not be found or is no longer available.');
    notFound.code = 'not_found';
    throw notFound;
  }
}

export async function toggleOpportunitySave(id, saved) {
  const sb = client();
  const user = await requireUser(sb);
  if (saved) {
    const { error } = await sb.from('saved_items')
      .delete().eq('user_id', user.id).eq('item_type', 'opportunity').eq('item_id', id);
    if (error) throw error;
    return false;
  }
  const { error } = await sb.from('saved_items').insert({ item_type: 'opportunity', item_id: id });
  if (error && error.code !== '23505') throw error;
  return true;
}
