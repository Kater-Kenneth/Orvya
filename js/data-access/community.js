// Supabase data access for the community module. No DOM and no rendering here:
// pages call these functions and decide how to show loading, empty and error states.
import { getClient } from '../supabase.js';
import { extensionFor } from '../community-utils.js';
import { classifyPostCategory } from '../taxonomy.js';

const POST_COLUMNS = 'id, content, category, location, media_paths, video_path, video_duration_seconds, status, published_at, created_at, author_id, author:profiles!posts_author_id_fkey(id, display_name, username, avatar_url)';
const COMMENT_COLUMNS = 'id, post_id, content, created_at, author_id, author:profiles!comments_author_id_fkey(id, display_name, username, avatar_url)';

function client() {
  const sb = getClient();
  if (!sb) { const error = new Error('Community is not connected to Supabase yet.'); error.code = 'unconfigured'; throw error; }
  return sb;
}

async function currentUser(sb) {
  const { data, error } = await sb.auth.getUser();
  if (error || !data?.user) { const e = new Error('Sign in to continue.'); e.code = 'auth_required'; throw e; }
  return data.user;
}

export function publicUrl(bucket, path) {
  if (!path) return '';
  const sb = getClient();
  if (!sb) return '';
  return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl || '';
}

export function postMediaUrl(bucket, path) {
  return publicUrl(bucket, path);
}

/** Per-category review flags from the database (falls back to taxonomy defaults in the UI). */
export async function fetchReviewSettings() {
  const sb = client();
  const { data, error } = await sb.from('category_settings').select('category, requires_review');
  if (error) throw error;
  return new Map((data || []).map((row) => [row.category, !!row.requires_review]));
}

async function hydratePosts(sb, posts, userId) {
  if (!posts.length) return posts;
  const ids = posts.map((post) => post.id);
  const authorIds = [...new Set(posts.map((post) => post.author_id).filter(Boolean))];
  const queries = [
    sb.from('reactions').select('post_id, reaction_type, user_id').in('post_id', ids),
    sb.from('comments').select('post_id').eq('status', 'published').in('post_id', ids),
  ];
  if (userId) queries.push(sb.from('saved_items').select('item_id').eq('item_type', 'post').eq('user_id', userId).in('item_id', ids));
  if (userId && authorIds.length) queries.push(sb.from('follows').select('following_id').eq('follower_id', userId).in('following_id', authorIds));
  const [reactionsResult, commentsResult, savesResult, followsResult] = await Promise.all(queries);
  if (reactionsResult.error) throw reactionsResult.error;
  if (commentsResult.error) throw commentsResult.error;
  if (savesResult?.error) throw savesResult.error;
  if (followsResult?.error) throw followsResult.error;

  const reactions = new Map();
  const myReaction = new Map();
  for (const row of reactionsResult.data || []) {
    if (!reactions.has(row.post_id)) reactions.set(row.post_id, { like: 0, love: 0, celebrate: 0, insightful: 0 });
    const counts = reactions.get(row.post_id);
    if (Object.hasOwn(counts, row.reaction_type)) counts[row.reaction_type] += 1;
    if (userId && row.user_id === userId) myReaction.set(row.post_id, row.reaction_type);
  }

  const commentCounts = new Map();
  for (const row of commentsResult.data || []) commentCounts.set(row.post_id, (commentCounts.get(row.post_id) || 0) + 1);

  const saved = new Set((savesResult?.data || []).map((row) => row.item_id));
  const followed = new Set((followsResult?.data || []).map((row) => row.following_id));
  return posts.map((post) => ({
    ...post,
    reactions: reactions.get(post.id) || { like: 0, love: 0, celebrate: 0, insightful: 0 },
    myReaction: myReaction.get(post.id) || null,
    commentCount: commentCounts.get(post.id) || 0,
    saved: saved.has(post.id),
    isFollowing: followed.has(post.author_id),
    isOwnPost: !!userId && post.author_id === userId,
  }));
}

/** Page of visible posts. RLS decides whether pending posts are visible (only to their author/staff). */
export async function fetchPostsPage({ q = '', category = 'all', page = 1, pageSize = 8, userId = null } = {}) {
  const sb = client();
  if (!userId) {
    const { data: session, error: authError } = await sb.auth.getSession();
    if (authError) throw authError;
    userId = session.session?.user?.id || null;
  }
  const from = (Math.max(1, page) - 1) * pageSize;
  const { data: ranked, error } = await sb.rpc('community_feed_page', {
    p_category: category && category !== 'all' ? category : null,
    p_search: String(q || '').trim() || null,
    p_page: Math.max(1, page),
    p_page_size: pageSize,
  });
  if (error) throw error;
  const ids = (ranked || []).map((row) => row.post_id);
  const total = Number(ranked?.[0]?.total_count || 0);
  let items = [];
  if (ids.length) {
    const { data, error: postError } = await sb.from('posts').select(POST_COLUMNS).in('id', ids);
    if (postError) throw postError;
    const byId = new Map((data || []).map((post) => [post.id, post]));
    items = ids.map((id) => byId.get(id)).filter(Boolean);
  }
  items = await hydratePosts(sb, items, userId);
  return { items, total, hasMore: from + ids.length < total };
}

/** Cursor-paginated public feed; the optional following filter is always scoped to auth.uid() in SQL. */
export async function fetchCommunityFeedPage({ q = '', category = 'all', following = false, cursor = null, pageSize = 8, userId = null } = {}) {
  const sb = client();
  const { data: ranked, error } = await sb.rpc('community_feed_cursor_page', {
    p_category: category && category !== 'all' ? category : null,
    p_search: String(q || '').trim() || null,
    p_following: !!following,
    p_cursor_rank: cursor?.rank ?? null,
    p_cursor_at: cursor?.at || null,
    p_cursor_id: cursor?.id || null,
    p_as_of: cursor?.asOf || null,
    p_page_size: pageSize,
  });
  if (error) throw error;
  const hasMore = (ranked || []).length > pageSize;
  const page = (ranked || []).slice(0, pageSize);
  const ids = page.map((row) => row.post_id);
  let items = [];
  if (ids.length) {
    const { data, error: postError } = await sb.from('posts').select(POST_COLUMNS).in('id', ids);
    if (postError) throw postError;
    const byId = new Map((data || []).map((post) => [post.id, post]));
    items = ids.map((id) => byId.get(id)).filter(Boolean);
  }
  items = await hydratePosts(sb, items, userId);
  const last = page[page.length - 1];
  return {
    items,
    hasMore,
    nextCursor: hasMore && last
      ? { rank: last.cursor_rank, at: last.cursor_at, id: last.cursor_id, asOf: last.cursor_as_of }
      : null,
  };
}

export async function fetchComments(postId) {
  const sb = client();
  const { data, error } = await sb.from('comments')
    .select(COMMENT_COLUMNS)
    .eq('post_id', postId)
    .eq('status', 'published')
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) throw error;
  return data || [];
}

export async function addComment(postId, content) {
  const sb = client();
  const { data, error } = await sb.from('comments')
    .insert({ post_id: postId, content: content.trim() })
    .select(COMMENT_COLUMNS)
    .single();
  if (error) throw error;
  return data;
}

export async function deleteComment(commentId) {
  const sb = client();
  const { error } = await sb.from('comments').delete().eq('id', commentId);
  if (error) throw error;
}

export async function setReaction(postId, reactionType, userId) {
  const sb = client();
  const { error: deleteError } = await sb.from('reactions')
    .delete().eq('post_id', postId).eq('user_id', userId);
  if (deleteError) throw deleteError;
  if (!reactionType) return;
  const { error } = await sb.from('reactions').insert({ post_id: postId, reaction_type: reactionType });
  if (error) throw error;
}

export async function toggleSave(postId, userId, saved) {
  const sb = client();
  if (saved) {
    const { error } = await sb.from('saved_items')
      .delete().eq('user_id', userId).eq('item_type', 'post').eq('item_id', postId);
    if (error) throw error;
    return false;
  }
  const { error } = await sb.from('saved_items').insert({ item_type: 'post', item_id: postId });
  if (error) throw error;
  return true;
}

export async function submitReport({ targetType = 'post', targetId, reason, description = '' }) {
  const sb = client();
  const { error } = await sb.from('reports').insert({
    target_type: targetType,
    target_id: targetId,
    reason,
    description: description.trim() || null,
  });
  if (error) throw error;
}

export async function blockUser(blockedId) {
  const sb = client();
  const { error } = await sb.from('user_blocks').insert({ blocked_id: blockedId });
  if (error && error.code !== '23505') throw error;
}

export function mediaUrl(bucket, path) {
  return publicUrl(bucket, path);
}

/** Upload images and/or one video, then insert the post. Cleans up uploaded files if the insert fails. */
export async function createPost({ content, location = '', images = [], video = null, videoDurationSeconds = null }) {
  const sb = client();
  const user = await currentUser(sb);
  const uploaded = [];
  try {
    const mediaPaths = [];
    for (const file of images) {
      const path = `${user.id}/${crypto.randomUUID()}.${extensionFor(file.name, file.type)}`;
      const { error } = await sb.storage.from('post-images').upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      uploaded.push(['post-images', path]); mediaPaths.push(path);
    }
    let videoPath = null;
    if (video) {
      const path = `${user.id}/${crypto.randomUUID()}.${extensionFor(video.name, video.type)}`;
      const { error } = await sb.storage.from('post-videos').upload(path, video, { contentType: video.type, upsert: false });
      if (error) throw error;
      uploaded.push(['post-videos', path]); videoPath = path;
    }
    const duration = video ? Math.min(3600, Math.max(1, Math.round(Number(videoDurationSeconds) || 1))) : null;
    const { data, error } = await sb.from('posts').insert({
      content: content.trim(),
      category: classifyPostCategory(content),
      location: location.trim() || null,
      media_paths: mediaPaths,
      video_path: videoPath,
      video_duration_seconds: duration,
    }).select('id, status, published_at').single();
    if (error) throw error;
    return data;
  } catch (error) {
    await Promise.allSettled(uploaded.map(([bucket, path]) => sb.storage.from(bucket).remove([path])));
    throw error;
  }
}

export async function updatePost(postId, { content, location = '' }) {
  const sb = client();
  const { data, error } = await sb.from('posts')
    .update({ content: content.trim(), category: classifyPostCategory(content), location: location.trim() || null })
    .eq('id', postId)
    .select('id, status, published_at')
    .single();
  if (error) throw error;
  return data;
}

export async function deletePost(post) {
  const sb = client();
  const { error } = await sb.from('posts').delete().eq('id', post.id);
  if (error) throw error;
  const files = [];
  for (const path of post.media_paths || []) files.push(['post-images', path]);
  if (post.video_path) files.push(['post-videos', post.video_path]);
  await Promise.allSettled(files.map(([bucket, path]) => sb.storage.from(bucket).remove([path])));
}
