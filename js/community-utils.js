// Pure community helpers. No DOM, no Supabase: safe to unit-test in Node.

export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];

export const REACTION_TYPES = [
  ['like', '👍', 'Like'],
  ['love', '❤️', 'Love'],
  ['celebrate', '🎉', 'Celebrate'],
  ['insightful', '💡', 'Insightful'],
];

export const REPORT_REASONS = [
  ['spam', 'Spam or repeated posting'],
  ['scam', 'Scam or fraud'],
  ['harassment', 'Harassment or bullying'],
  ['impersonation', 'Impersonation'],
  ['misleading', 'Misleading content'],
  ['misinformation', 'Misinformation'],
  ['hate_or_violence', 'Hate or violence'],
  ['inappropriate', 'Inappropriate content'],
  ['illegal', 'Illegal activity'],
  ['other', 'Something else'],
];

const MIME_EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v',
};

/** A conservative extension for a storage path. Never trusts an arbitrary filename. */
export function extensionFor(name = '', type = '') {
  if (MIME_EXT[type]) return MIME_EXT[type];
  const match = /\.([a-z0-9]{2,5})$/i.exec(String(name || '').trim());
  const ext = match ? match[1].toLowerCase() : '';
  return ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm', 'mov', 'm4v'].includes(ext) ? ext : 'bin';
}

/**
 * Validate a composer selection. The database/storage buckets enforce the same limits,
 * but this gives people a clear message before any upload starts.
 */
export function validateMediaSelection({ images = [], video = null } = {}) {
  if (images.length && video) return { ok: false, message: 'Add images or one video, not both.' };
  if (images.length > MAX_IMAGES) return { ok: false, message: `Add at most ${MAX_IMAGES} images.` };
  for (const image of images) {
    if (!IMAGE_TYPES.includes(image?.type)) return { ok: false, message: 'Images must be JPEG, PNG or WebP.' };
    if ((image?.size || 0) > MAX_IMAGE_BYTES) return { ok: false, message: 'Each image must be 5 MB or smaller.' };
  }
  if (video) {
    if (!VIDEO_TYPES.includes(video.type)) return { ok: false, message: 'Videos must be MP4, WebM or MOV.' };
    if ((video.size || 0) > MAX_VIDEO_BYTES) return { ok: false, message: 'A video must be 50 MB or smaller.' };
  }
  return { ok: true, message: '' };
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export function postCanEdit(post, userId) {
  return !!userId && !!post && post.author_id === userId;
}

export function countReactionRows(rows = []) {
  const counts = { like: 0, love: 0, celebrate: 0, insightful: 0 };
  for (const row of rows) if (Object.hasOwn(counts, row.reaction_type)) counts[row.reaction_type] += 1;
  return counts;
}

export function reportReasonLabel(id) {
  return REPORT_REASONS.find(([reason]) => reason === id)?.[1] ?? 'Something else';
}

/** Friendly error text. Does not expose raw database details to the page. */
export function friendlyCommunityError(error) {
  const code = error?.code;
  if (code === 'unconfigured') return 'Community is not connected to Supabase yet.';
  if (code === '42501') return 'You do not have permission to do that.';
  if (code === '23505') return 'You have already done that.';
  if (code === '23514') return 'That post breaks a content rule. Check the text and media and try again.';
  if (code === '22023') return 'Please check the post and try again.';
  if (/rate limit|too many/i.test(error?.message || '')) return 'You are posting too quickly. Please wait a moment and try again.';
  if (/payload too large|exceeded the maximum/i.test(error?.message || '')) return 'That file is too large. Choose a smaller file.';
  return 'Something went wrong. Check your connection and try again.';
}
