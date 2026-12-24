// Profile data access. Only PUBLIC profile columns are ever requested; email and other private data never come from here.
import { getClient } from '../supabase.js';
import { explainAuthError, USERNAME_RULE, normaliseUsername } from '../auth-utils.js';
import { validate, required, maxLength } from '../validation.js';

const PUBLIC_COLUMNS = 'id, display_name, username, avatar_url, bio, location, headline, created_at';
const result = (error, data) => (error ? { ok: false, ...friendly(error) } : { ok: true, data });
function friendly(error) {
  if (error.code === '23505') return { message: 'That username is already taken.', code: 'username_taken' };
  if (error.code === '23514') return { message: 'One of those values is not allowed. Please check the form.', code: 'check_violation' };
  if (error.code === '42501' || error.code === 'PGRST301') return { message: 'You do not have permission to do that.', code: 'forbidden' };
  const e = explainAuthError(error); return { message: e.message, code: e.code, sessionLost: e.sessionLost };
}

export async function fetchProfile({ id, username }) {
  const sb = getClient(); if (!sb) return { ok: false, message: 'Orvya is not connected yet.', code: 'unconfigured' };
  let q = sb.from('profiles').select(PUBLIC_COLUMNS);
  q = id ? q.eq('id', id) : q.eq('username', normaliseUsername(username));
  const { data, error } = await q.maybeSingle();
  return result(error, data);
}

export async function fetchFollowStats(profileId, viewerId = null) {
  const sb = getClient();
  if (!sb) throw new Error('Orvya is not connected yet.');
  const queries = [
    sb.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followed_id', profileId),
    sb.from('follows').select('followed_id', { count: 'exact', head: true }).eq('follower_id', profileId),
  ];
  if (viewerId && viewerId !== profileId) {
    queries.push(sb.from('follows').select('followed_id').eq('follower_id', viewerId).eq('followed_id', profileId).maybeSingle());
  }
  const [followers, following, relationship] = await Promise.all(queries);
  if (followers.error) throw followers.error;
  if (following.error) throw following.error;
  if (relationship?.error) throw relationship.error;
  return {
    followers: followers.count || 0,
    following: following.count || 0,
    isFollowing: !!relationship?.data,
  };
}

export async function followCreator(profileId) {
  const sb = getClient();
  if (!sb) throw new Error('Orvya is not connected yet.');
  const { error } = await sb.from('follows').insert({ followed_id: profileId });
  if (error) throw error;
}

export async function unfollowCreator(profileId) {
  const sb = getClient();
  if (!sb) throw new Error('Orvya is not connected yet.');
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError) throw userError;
  if (!userData?.user) throw new Error('Sign in to continue.');
  const { error } = await sb.from('follows').delete()
    .eq('follower_id', userData.user.id)
    .eq('followed_id', profileId);
  if (error) throw error;
}

/** Client-side checks give instant feedback; the database repeats every rule (CHECK constraints), so these are not the security boundary. */
export function validateProfile(v) {
  const rules = { display_name: [required('Display name'), maxLength(60, 'Display name')], bio: [maxLength(500, 'Bio')], location: [maxLength(100, 'Location')], headline: [maxLength(120, 'Headline')],
    username: [(x) => (!x || USERNAME_RULE.test(normaliseUsername(x)) ? null : 'Username must be 3-30 characters: lowercase letters, numbers and underscores.')] };
  return validate(v, rules);
}
export async function updateMyProfile(userId, v) {
  const sb = getClient(); if (!sb) return { ok: false, message: 'Orvya is not connected yet.', code: 'unconfigured' };
  const fields = { display_name: v.display_name.trim(), username: v.username ? normaliseUsername(v.username) : null,
    bio: v.bio?.trim() || null, location: v.location?.trim() || null, headline: v.headline?.trim() || null };
  const { data, error } = await sb.from('profiles').update(fields).eq('id', userId).select(PUBLIC_COLUMNS).maybeSingle();
  if (!error && !data) return { ok: false, message: 'Your account is restricted, so profile changes are turned off.', code: 'restricted' };
  return result(error, data);
}

export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
/** Re-draws the chosen image at most 512px wide as WebP/JPEG. This also strips location (EXIF) data from phone photos. */
export async function prepareAvatar(file) {
  if (!AVATAR_TYPES.includes(file.type)) return { ok: false, message: 'Please choose a JPEG, PNG or WebP image.' };
  if (file.size > AVATAR_MAX_BYTES) return { ok: false, message: 'That image is larger than 5 MB. Please choose a smaller one.' };
  try {
    const bmp = await createImageBitmap(file); const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/webp', 0.86));
    if (!blob) return { ok: false, message: 'That image could not be processed.' };
    return { ok: true, blob, type: blob.type };
  } catch { return { ok: false, message: 'That image could not be read. Try a different file.' }; }
}
export async function uploadAvatar(userId, file) {
  const sb = getClient(); if (!sb) return { ok: false, message: 'Orvya is not connected yet.', code: 'unconfigured' };
  const prep = await prepareAvatar(file); if (!prep.ok) return prep;
  const path = `${userId}/avatar-${Date.now()}.webp`;                                // folder = user id: the Storage policy only allows your own folder
  const up = await sb.storage.from('avatars').upload(path, prep.blob, { contentType: prep.type, upsert: false, cacheControl: '3600' });
  if (up.error) return { ok: false, message: 'Upload failed. Please try again.', code: up.error.statusCode ?? 'upload' };
  const { data } = sb.storage.from('avatars').getPublicUrl(path);
  const upd = await sb.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', userId).select(PUBLIC_COLUMNS).maybeSingle();
  if (!upd.error && !upd.data) return { ok: false, message: 'Your account is restricted, so profile changes are turned off.', code: 'restricted' };
  return result(upd.error, upd.data);
}
