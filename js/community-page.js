// Community page controller. Renders real Supabase data when configured; otherwise shows
// a clear "not connected" state and a sample preview link. All user content is rendered
// with text nodes through el(); no untrusted HTML is inserted.
import { el, icon, avatar, skeleton, emptyState, errorState, toast, openModal, confirmDialog, initDropdown } from './ui.js';
import { authState, initAuth, isAuthConfigured } from './auth.js';
import { CATEGORIES, categoryLabel, categoryTone, categoryIsReviewed, classifyPostCategory } from './taxonomy.js';
import { timeAgo } from './format.js';
import { followToggle } from './follow-toggle.js';
import { REACTION_TYPES, REPORT_REASONS, validateMediaSelection, friendlyCommunityError, formatDuration, postCanEdit, MAX_IMAGES } from './community-utils.js';
import {
  fetchCommunityFeedPage, fetchReviewSettings, fetchComments, addComment, deleteComment,
  setReaction, toggleSave, submitReport, blockUser, createPost, updatePost, deletePost,
  postMediaUrl,
} from './data-access/community.js';

const $ = (id) => document.getElementById(id);
const state = {
  q: '', category: 'all', feedTab: 'local', cursor: null, pageSize: 8, req: 0,
  posts: new Map(), reviews: new Map(), user: null,
  composerImages: [], composerVideo: null, composerVideoDuration: null,
  editingId: null, openComments: new Set(),
};

function authUser() {
  return authState().user;
}

function signInPrompt(verb) {
  openModal({
    title: 'Sign in to continue',
    body: `You need an Orvya account to ${verb}.`,
    actions: [
      { label: 'Log in', class: 'btn--ghost', onClick: () => { location.href = `login.html?next=${encodeURIComponent('community.html')}`; } },
      { label: 'Create account', onClick: () => { location.href = 'register.html'; } },
    ],
  });
}

function reviewNotice(category) {
  const reviewed = state.reviews.has(category) ? state.reviews.get(category) : categoryIsReviewed(category);
  if (!reviewed) return null;
  return el('p', { class: 'alert alert--info t-small' },
    el('span', {}, `Posts in ${categoryLabel(category)} are checked by moderators before they appear. We review behaviour — respect, accuracy, no threats or impersonation — never which side you take.`));
}

function publicProfileHref(author) {
  if (!author) return 'profile.html';
  return author.username
    ? `profile.html?u=${encodeURIComponent(author.username)}`
    : author.id ? `profile.html?id=${encodeURIComponent(author.id)}` : 'profile.html';
}

function mediaGallery(post) {
  const images = (post.media_paths || []).map((path) => postMediaUrl('post-images', path)).filter(Boolean);
  if (post.video_path) {
    const src = postMediaUrl('post-videos', post.video_path);
    return el('div', { class: 'post__video-wrap' },
      el('video', {
        class: 'post__video', controls: true, controlsList: 'nodownload', disablePictureInPicture: true, preload: 'metadata', playsinline: true,
        src, 'aria-label': `Video attached to post by ${post.author?.display_name || 'member'}`,
        onContextMenu: (event) => event.preventDefault(),
      }),
      el('span', { class: 'video-badge' }, `Video${post.video_duration_seconds ? ` · ${formatDuration(post.video_duration_seconds)}` : ''}`));
  }
  if (!images.length) return null;
  return el('div', { class: `post__images post__images--${Math.min(images.length, 4)}` },
    images.map((src, index) => el('img', {
      src, alt: `Image ${index + 1} attached to post by ${post.author?.display_name || 'member'}`,
      loading: 'lazy', decoding: 'async',
    })));
}

function commentRow(comment) {
  const canDelete = state.user && comment.author_id === state.user.id;
  return el('li', { class: 'comment', 'data-comment': comment.id },
    avatar({ name: comment.author?.display_name || 'Member', src: comment.author?.avatar_url || '', size: '2rem' }),
    el('div', { class: 'comment__body' },
      el('div', { class: 'comment__meta' },
        el('a', { href: publicProfileHref(comment.author), class: 'comment__author' }, comment.author?.display_name || 'Member'),
        el('time', { class: 't-caption', datetime: comment.created_at }, timeAgo(comment.created_at))),
      el('p', { class: 'comment__text' }, comment.content),
      canDelete && el('button', {
        class: 'link-btn t-caption', type: 'button',
        onClick: async () => {
          if (!await confirmDialog({ title: 'Delete comment?', message: 'This cannot be undone.', confirmText: 'Delete', danger: true })) return;
          try { await deleteComment(comment.id); comment.closest('li').remove(); toast('Comment deleted.', 'success'); }
          catch (error) { toast(friendlyCommunityError(error), 'error'); }
        },
      }, 'Delete')));
}

async function toggleComments(card, post) {
  const panel = card.querySelector('.comments-panel');
  if (!panel) return;
  if (!panel.hidden) { panel.hidden = true; return; }
  panel.hidden = false;
  const list = panel.querySelector('.comments-list');
  const countEl = card.querySelector('[data-comment-count]');
  list.replaceChildren(el('li', { class: 'comment' }, skeleton(2)));
  try {
    const comments = await fetchComments(post.id);
    list.replaceChildren(...(comments.length ? comments.map(commentRow) : [el('li', { class: 't-caption t-muted' }, 'No comments yet. Start the conversation.')]));
    if (countEl) countEl.textContent = comments.length ? `(${comments.length})` : '';
  } catch (error) {
    list.replaceChildren(el('li', { class: 't-caption' }, friendlyCommunityError(error)));
  }
}

function reportDialog(targetType, targetId, label) {
  const reason = el('select', { class: 'control', id: 'report-reason' }, REPORT_REASONS.map(([value, text]) => el('option', { value }, text)));
  const description = el('textarea', { class: 'control', id: 'report-description', rows: '3', maxlength: '1000', placeholder: 'Tell moderators what is wrong (optional).' });
  const body = el('form', { class: 'stack', onSubmit: async (event) => {
    event.preventDefault();
    if (!state.user) { location.href = `login.html?next=${encodeURIComponent('community.html')}`; return; }
    try {
      await submitReport({ targetType, targetId, reason: reason.value, description: description.value });
      modal.close(); toast('Report sent to moderators. Thank you.', 'success');
    } catch (error) {
      if (error?.code === '23505') { modal.close(); toast('You already have an open report for this item.', 'info'); }
      else toast(friendlyCommunityError(error), 'error');
    }
  } },
    el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'report-reason' }, 'Reason'), reason),
    el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'report-description' }, 'Details'), description),
    el('div', { class: 'cluster' }, el('button', { class: 'btn btn--danger', type: 'submit' }, 'Send report'),
      el('button', { class: 'btn btn--ghost', type: 'button', onClick: () => modal.close() }, 'Cancel')));
  const modal = openModal({ title: `Report ${label}`, body });
}

function renderPostCard(post) {
  const authorName = post.author?.display_name || 'Member';
  const authorHref = publicProfileHref(post.author);
  const mine = postCanEdit(post, state.user?.id);
  const reviewOn = state.reviews.has(post.category) ? state.reviews.get(post.category) : categoryIsReviewed(post.category);
  const counts = post.reactions || { like: 0, love: 0, celebrate: 0, insightful: 0 };

  const menu = el('div', { class: 'dropdown' },
    el('button', { class: 'icon-btn', type: 'button', 'data-dropdown-toggle': '', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `More options for post by ${authorName}` }, icon('more')),
    el('div', { class: 'dropdown__menu', role: 'menu', hidden: true },
      mine && el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => startEdit(post) }, 'Edit'),
      mine && el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => removePost(post) }, 'Delete'),
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => toggleSavePost(post) }, post.saved ? 'Remove from saved' : 'Save'),
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => sharePost(post) }, 'Share'),
      !mine && el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => reportDialog('post', post.id, 'this post') }, 'Report'),
      !mine && post.author_id && el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => blockAuthor(post.author_id, authorName) }, 'Block user')));
  initDropdown(menu);

  const pending = post.status === 'pending';
  const followButton = post.author_id && state.user?.id !== post.author_id
    ? followToggle(post.author, post.isFollowing)
    : null;
  const card = el('article', { class: `post glass ${pending ? 'post--pending' : ''}`, id: `post-${post.id}`, 'aria-label': `Post by ${authorName}` },
    el('header', { class: 'post__head' },
      el('div', { class: 'post__who' },
        el('div', { class: 'cluster' },
          el('a', { class: 'post__author', href: authorHref }, authorName),
          followButton,
          pending && el('span', { class: 'badge badge--warning' }, reviewOn ? 'Awaiting review' : 'Not published')),
        el('span', { class: 't-meta' }, el('time', { datetime: post.published_at || post.created_at }, timeAgo(post.published_at || post.created_at)), post.location ? ` · ${post.location}` : '')),
      el('a', { class: 'post__avatar-link', href: authorHref, 'aria-label': `View ${authorName}'s profile` },
        avatar({ name: authorName, src: post.author?.avatar_url || '', size: '2.6rem' })), menu),
    el('p', { class: 'post__body' }, post.content),
    mediaGallery(post),
    el('div', { class: 'post__tags' },
      el('span', { class: `tag tone-${categoryTone(post.category)}` }, categoryLabel(post.category)),
      pending && el('span', { class: 't-caption' }, reviewOn ? 'Only you can see this until a moderator approves it.' : 'Not published yet.')),
    el('div', { class: 'post__actions' },
      REACTION_TYPES.map(([id, emoji, label]) => {
        const active = post.myReaction === id;
        return el('button', {
          class: `reaction ${active ? 'reaction--active' : ''}`, type: 'button', 'data-reaction': id,
          'aria-pressed': String(active), 'aria-label': `${label} post by ${authorName}`,
          onClick: () => react(post, active ? null : id),
        }, emoji, counts[id] ? el('span', { class: 'reaction__count' }, String(counts[id])) : null);
      })),
    el('div', { class: 'post__actions post__actions--secondary' },
      el('button', { class: 'comment-input', type: 'button', 'aria-expanded': 'false', onClick: () => toggleComments(card, post) },
        el('span', { 'data-comment-count': '' }, post.commentCount ? `(${post.commentCount})` : ''), ' Write a comment…'),
      post.saved && el('span', { class: 'badge badge--info' }, 'Saved')),
    el('section', { class: 'comments-panel', hidden: true, 'aria-label': `Comments on post by ${authorName}` },
      el('ul', { class: 'comments-list', role: 'list' }),
      el('form', { class: 'comment-form', onSubmit: async (event) => {
        event.preventDefault();
        if (!state.user) { signInPrompt('comment'); return; }
        const input = event.currentTarget.querySelector('input');
        const text = input.value.trim();
        if (!text) { input.focus(); return; }
        const button = event.currentTarget.querySelector('button[type=submit]');
        button.disabled = true;
        try {
          const comment = await addComment(post.id, text);
          const list = card.querySelector('.comments-list');
          const empty = list.querySelector('.t-caption.t-muted');
          if (empty) empty.remove();
          list.append(commentRow(comment));
          input.value = '';
          const countEl = card.querySelector('[data-comment-count]');
          post.commentCount = (post.commentCount || 0) + 1;
          if (countEl) countEl.textContent = `(${post.commentCount})`;
        } catch (error) { toast(friendlyCommunityError(error), 'error'); }
        finally { button.disabled = false; }
      } },
        el('label', { class: 'sr-only', for: `comment-${post.id}` }, `Write a comment on post by ${authorName}`),
        el('input', { class: 'control', id: `comment-${post.id}`, type: 'text', maxlength: '2000', placeholder: 'Write a comment…', autocomplete: 'off' }),
        el('button', { class: 'btn btn--sm', type: 'submit' }, 'Post'))));
  return card;
}

async function sharePost(post) {
  const url = `${location.origin}${location.pathname}#post-${post.id}`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Orvya', url }); return; }
    await navigator.clipboard.writeText(url); toast('Link copied.', 'success');
  } catch (error) { if (error?.name !== 'AbortError') toast('Could not share. Copy the address from your browser instead.', 'error'); }
}

async function react(post, nextType) {
  if (!state.user) { signInPrompt('react to posts'); return; }
  const previous = { type: post.myReaction, counts: { ...post.reactions } };
  const oldType = post.myReaction;
  post.reactions = { ...post.reactions };
  if (oldType) post.reactions[oldType] = Math.max(0, post.reactions[oldType] - 1);
  if (nextType) post.reactions[nextType] += 1;
  post.myReaction = nextType;
  refreshCard(post);
  try { await setReaction(post.id, nextType, state.user.id); }
  catch (error) { post.myReaction = previous.type; post.reactions = previous.counts; refreshCard(post); toast(friendlyCommunityError(error), 'error'); }
}

async function toggleSavePost(post) {
  if (!state.user) { signInPrompt('save posts'); return; }
  try {
    post.saved = await toggleSave(post.id, state.user.id, post.saved);
    refreshCard(post);
    toast(post.saved ? 'Post saved.' : 'Removed from saved.', 'success');
  } catch (error) { toast(friendlyCommunityError(error), 'error'); }
}

async function blockAuthor(blockedId, name) {
  if (!await confirmDialog({ title: `Block ${name}?`, message: 'You will no longer see their posts or comments. They will not be told.', confirmText: 'Block', danger: true })) return;
  try { await blockUser(blockedId); toast(`${name} is blocked.`, 'success'); load(true); }
  catch (error) { toast(friendlyCommunityError(error), 'error'); }
}

function refreshCard(post) {
  const existing = document.getElementById(`post-${post.id}`);
  if (!existing) return;
  const wasOpen = !existing.querySelector('.comments-panel')?.hidden;
  const replacement = renderPostCard(post);
  existing.replaceWith(replacement);
  if (wasOpen) toggleComments(replacement, post);
}

function startEdit(post) {
  state.editingId = post.id;
  fillComposer(post);
  document.getElementById('composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('composer-text')?.focus();
}

async function removePost(post) {
  if (!await confirmDialog({ title: 'Delete this post?', message: 'This also removes its comments and media. It cannot be undone.', confirmText: 'Delete', danger: true })) return;
  try {
    await deletePost(post);
    document.getElementById(`post-${post.id}`)?.remove();
    state.posts.delete(post.id);
    toast('Post deleted.', 'success');
  } catch (error) { toast(friendlyCommunityError(error), 'error'); }
}

function syncComposer() {
  const text = $('composer-text');
  const count = $('composer-count');
  if (text && count) count.textContent = `${text.value.length} / 5000`;
  const submit = $('composer-submit');
  if (submit) submit.textContent = state.editingId ? 'Save changes' : 'Post';
  const cancel = $('composer-cancel');
  if (cancel) cancel.hidden = !state.editingId;
  const notice = $('composer-review');
  if (notice) {
    const category = classifyPostCategory(text?.value || '');
    $('composer-category-display').textContent = categoryLabel(category);
    const reviewed = state.reviews.has(category) ? state.reviews.get(category) : categoryIsReviewed(category);
    notice.hidden = !reviewed;
    notice.textContent = reviewed ? 'Posts in this category are checked by a moderator before they appear publicly.' : '';
  }
}

function fillComposer(post = null) {
  const text = $('composer-text');
  if (!text) return;
  $('composer-location').value = post?.location || state.user?.user_metadata?.location || '';
  text.value = post?.content || '';
  state.editingId = post?.id || null;
  if (post) { state.composerImages = []; state.composerVideo = null; }
  renderImagePreviews();
  syncComposer();
}

function renderImagePreviews() {
  const box = $('composer-image-previews');
  if (!box) return;
  box.replaceChildren(...state.composerImages.map((file, index) => el('div', { class: 'preview-tile' },
    el('span', { class: 't-caption preview-tile__name' }, file.name),
    el('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${file.name}`, onClick: () => { state.composerImages.splice(index, 1); renderImagePreviews(); } }, icon('close')))));
}

function resetComposer() {
  state.editingId = null; state.composerImages = []; state.composerVideo = null; state.composerVideoDuration = null;
  const text = $('composer-text'); if (text) text.value = '';
  const images = $('composer-images'); if (images) images.value = '';
  const video = $('composer-video'); if (video) video.value = '';
  const preview = $('composer-video-preview'); if (preview) { preview.hidden = true; preview.querySelector('video')?.removeAttribute('src'); }
  const locationEl = $('composer-location'); if (locationEl) locationEl.value = '';
  renderImagePreviews(); syncComposer();
}

function wireComposer() {
  const text = $('composer-text');
  const form = $('composer-form');
  if (!form) return;
  text.addEventListener('input', syncComposer);
  $('composer-images').addEventListener('change', (event) => {
    const files = [...event.target.files].slice(0, MAX_IMAGES);
    if (files.length) {
      // Selecting photos replaces any already-selected video; the two cannot be mixed.
      state.composerVideo = null; state.composerVideoDuration = null;
      $('composer-video').value = '';
      const preview = $('composer-video-preview'); preview.hidden = true; preview.replaceChildren();
    }
    const check = validateMediaSelection({ images: files });
    if (!check.ok) { toast(check.message, 'error'); event.target.value = ''; return; }
    state.composerImages = files; renderImagePreviews();
  });
  $('composer-video').addEventListener('change', (event) => {
    const file = event.target.files[0] || null;
    if (file) {
      if (state.composerImages.length) { state.composerImages = []; $('composer-images').value = ''; renderImagePreviews(); }
      const check = validateMediaSelection({ video: file });
      if (!check.ok) { toast(check.message, 'error'); event.target.value = ''; return; }
    }
    state.composerVideo = file; state.composerVideoDuration = null;
    const preview = $('composer-video-preview');
    preview.replaceChildren();
    if (file) {
      const url = URL.createObjectURL(file);
      const player = el('video', { controls: true, controlsList: 'nodownload', disablePictureInPicture: true, preload: 'metadata', src: url, class: 'post__video', onContextMenu: (e) => e.preventDefault() });
      player.addEventListener('loadedmetadata', () => { state.composerVideoDuration = Number.isFinite(player.duration) ? player.duration : null; });
      preview.append(player, el('p', { class: 't-caption' }, `${file.name} · video`));
      preview.hidden = false;
    } else preview.hidden = true;
  });
  $('composer-cancel')?.addEventListener('click', () => { resetComposer(); toast('Edit cancelled.', 'info'); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.user) { signInPrompt('post'); return; }
    const content = text.value.trim();
    if (!content) { toast('Write something before posting.', 'error'); text.focus(); return; }
    if (content.length > 5000) { toast('Posts can be at most 5000 characters.', 'error'); return; }
    if (state.composerImages.length || state.composerVideo) {
      if (state.editingId) { toast('Media cannot be changed while editing. Delete and repost to change media.', 'info'); return; }
      const check = validateMediaSelection({ images: state.composerImages, video: state.composerVideo });
      if (!check.ok) { toast(check.message, 'error'); return; }
    }
    const submit = $('composer-submit');
    submit.disabled = true;
    const original = submit.textContent;
    submit.textContent = state.editingId ? 'Saving…' : 'Posting…';
    try {
      if (state.editingId) {
        const updated = await updatePost(state.editingId, { content, location: $('composer-location').value });
        toast(updated.status === 'pending' ? 'Saved. A moderator will review it before it appears publicly.' : 'Post updated.', 'success');
        resetComposer(); await load(true);
      } else {
        const created = await createPost({ content, location: $('composer-location').value, images: state.composerImages, video: state.composerVideo, videoDurationSeconds: state.composerVideoDuration });
        toast(created.status === 'pending' ? 'Submitted for review. Only you can see it until a moderator approves it.' : 'Posted.', 'success');
        resetComposer(); await load(true);
        if (created.status === 'published') document.getElementById(`post-${created.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (error) {
      if (error?.code === 'auth_required') { toast('Your session has ended. Sign in again to continue.', 'error'); }
      else toast(friendlyCommunityError(error), 'error');
    } finally { submit.disabled = false; submit.textContent = original; }
  });
  syncComposer();
}

function renderChips() {
  const host = $('community-chips');
  if (!host) return;
  const ids = ['all', ...CATEGORIES.map((c) => c.id)];
  host.replaceChildren(...ids.map((id) => el('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(id === state.category),
    onClick: () => { state.category = id; renderChips(); load(true); },
  }, id === 'all' ? 'All' : categoryLabel(id))));
}

function renderFeedTabs() {
  const host = $('community-feed-tabs');
  if (!host) return;
  host.replaceChildren(...[
    ['local', 'For You / Local'],
    ['following', 'Following'],
  ].map(([id, label]) => el('button', {
    class: 'chip',
    type: 'button',
    role: 'tab',
    'aria-selected': String(state.feedTab === id),
    onClick: () => {
      if (id === 'following' && !state.user) { signInPrompt('see posts from creators you follow'); return; }
      state.feedTab = id;
      renderFeedTabs();
      load(true);
    },
  }, label)));
}

async function load(reset) {
  const req = ++state.req;
  const list = $('community-list');
  const more = $('community-more');
  const status = $('community-status');
  if (reset) {
    state.cursor = null;
    list.replaceChildren(...Array.from({ length: 3 }, () => el('div', { class: 'glass post' }, skeleton(3))));
    more.hidden = true; status.textContent = 'Loading posts…';
  }
  more.disabled = true;
  try {
    const res = await fetchCommunityFeedPage({
      q: state.q,
      category: state.category,
      following: state.feedTab === 'following',
      cursor: reset ? null : state.cursor,
      pageSize: state.pageSize,
      userId: state.user?.id || null,
    });
    if (req !== state.req) return;
    if (reset) { list.replaceChildren(); state.posts.clear(); }
    for (const post of res.items) { state.posts.set(post.id, post); list.append(renderPostCard(post)); }
    if (!list.children.length) {
      list.replaceChildren(emptyState({
        title: 'No posts found',
        message: 'Try different keywords or another category.',
        action: el('button', { class: 'btn btn--ghost', type: 'button', onClick: () => { $('community-search').value = ''; state.q = ''; state.category = 'all'; renderChips(); load(true); } }, 'Clear filters'),
      }));
    }
    state.cursor = res.nextCursor;
    more.hidden = !res.hasMore;
    status.textContent = res.items.length ? `Showing ${list.querySelectorAll('article').length} posts.` : '';
  } catch (error) {
    if (req !== state.req) return;
    if (reset) {
      list.replaceChildren(errorState({ message: friendlyCommunityError(error), onRetry: () => load(true) }));
      status.textContent = '';
    } else toast(friendlyCommunityError(error), 'error');
  } finally { if (req === state.req) more.disabled = false; }
}

async function init() {
  if (!isAuthConfigured()) {
    $('community-gate').hidden = false;
    $('community-gate').replaceChildren(errorState({
      title: 'Community is not connected yet',
      message: 'Add your Supabase URL and public key in js/config.js to load the live community. Until then, the homepage preview uses clearly marked sample content.',
      onRetry: null,
    }));
    return;
  }
  $('community-app').hidden = false;
  await initAuth();
  state.user = authUser();
  document.addEventListener('orvya:follow', (event) => {
    for (const post of state.posts.values()) {
      if (post.author_id === event.detail.profileId) post.isFollowing = event.detail.following;
    }
  });
  document.addEventListener('orvya:auth', (event) => {
    const previous = state.user?.id;
    state.user = event.detail.user;
    if (!state.user && state.feedTab === 'following') {
      state.feedTab = 'local';
      renderFeedTabs();
    }
    if (state.user?.id && state.user.id !== previous) {
      fillComposer(null);
      load(true);
    } else if (!state.user && previous) {
      state.user = null;
      load(true);
    }
  });
  try { state.reviews = await fetchReviewSettings(); } catch { state.reviews = new Map(); }
  wireComposer();
  fillComposer(null);
  renderFeedTabs();
  renderChips();
  let timer;
  $('community-search').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = $('community-search').value; load(true); }, 300);
  });
  $('community-search').closest('form')?.addEventListener('submit', (event) => event.preventDefault());
  $('community-more').addEventListener('click', () => load(false));
  await load(true);
}

if (typeof document !== 'undefined' && document.getElementById('community-app')) init();
