// Homepage live community feed, used only when Supabase is configured.
// Falls back to the clearly marked sample feed in js/feed.js otherwise.
import { el, icon, avatar, skeleton, emptyState, errorState, toast } from './ui.js';
import { CATEGORIES, categoryLabel, categoryTone } from './taxonomy.js';
import { timeAgo } from './format.js';
import { followToggle } from './follow-toggle.js';
import { fetchPostsPage, mediaUrl } from './data-access/community.js';

const postUrl = (post) => `community.html#post-${post.id}`;

function card(post) {
  const author = post.author?.display_name || 'Member';
  const authorHref = post.author?.username
    ? `profile.html?u=${encodeURIComponent(post.author.username)}`
    : post.author?.id ? `profile.html?id=${encodeURIComponent(post.author.id)}` : 'profile.html';
  const images = (post.media_paths || []).map((path) => mediaUrl('post-images', path)).filter(Boolean);
  const totalReactions = Object.values(post.reactions || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const followButton = post.author?.id && !post.isOwnPost ? followToggle(post.author, post.isFollowing) : null;
  return el('article', { class: 'post glass', id: `home-post-${post.id}`, 'aria-label': `Post by ${author}` },
    el('header', { class: 'post__head' },
      el('div', { class: 'post__who' },
        el('div', { class: 'cluster' }, el('a', { class: 'post__author', href: authorHref }, author), followButton),
        el('span', { class: 't-meta' }, el('time', { datetime: post.published_at || post.created_at }, timeAgo(post.published_at || post.created_at)), post.location ? ` · ${post.location}` : '')),
      el('a', { class: 'post__avatar-link', href: authorHref, 'aria-label': `View ${author}'s profile` },
        avatar({ name: author, src: post.author?.avatar_url || '', size: '2.5rem' }))),
    post.video_path && el('div', { class: 'post__video-wrap' },
      el('video', { class: 'post__video', controls: true, controlsList: 'nodownload', disablePictureInPicture: true, preload: 'metadata', playsinline: true, src: mediaUrl('post-videos', post.video_path), 'aria-label': `Video attached to post by ${author}`, onContextMenu: (event) => event.preventDefault() }),
      el('span', { class: 'video-badge' }, 'Video')),
    images.length ? el('div', { class: `post__images post__images--${Math.min(images.length, 4)}` },
      images.map((src, index) => el('img', { src, alt: `Image ${index + 1} attached to post by ${author}`, loading: 'lazy', decoding: 'async' }))) : null,
    el('p', { class: 'post__body' }, post.content),
    el('div', { class: 'post__tags' },
      el('span', { class: `tag tone-${categoryTone(post.category)}` }, categoryLabel(post.category)),
      post.status === 'pending' && el('span', { class: 'badge badge--warning' }, 'Awaiting review')),
    el('div', { class: 'post__actions' },
      el('a', { class: 'comment-input', href: postUrl(post) }, totalReactions ? `${totalReactions} reaction${totalReactions === 1 ? '' : 's'}` : 'React'),
      el('a', { class: 'comment-input', href: postUrl(post) }, post.commentCount ? `${post.commentCount} comment${post.commentCount === 1 ? '' : 's'}` : 'Write a comment…'),
      el('a', { class: 'btn btn--ghost btn--sm', href: postUrl(post) }, 'Open')));
}

export function mountRealHomeFeed({ listEl, chipsEl, searchInput, moreBtn, statusEl, pageSize = 6 }) {
  const state = { q: '', category: 'all', page: 0, req: 0 };
  const ids = ['all', ...CATEGORIES.map((c) => c.id)];
  const chips = ids.map((id) => el('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(id === 'all'),
    onClick: () => { state.category = id; syncChips(); load(true); },
  }, id === 'all' ? 'All' : categoryLabel(id)));
  chipsEl.replaceChildren(...chips);
  const syncChips = () => chips.forEach((chip, index) => chip.setAttribute('aria-pressed', String(ids[index] === state.category)));
  const clear = () => { state.q = ''; state.category = 'all'; searchInput.value = ''; syncChips(); load(true); };

  async function load(reset) {
    const req = ++state.req;
    if (reset) {
      state.page = 0;
      listEl.replaceChildren(...Array.from({ length: 3 }, () => el('div', { class: 'glass post' }, skeleton(3))));
      moreBtn.hidden = true; statusEl.textContent = 'Loading posts…';
    }
    moreBtn.disabled = true;
    try {
      const res = await fetchPostsPage({ q: state.q, category: state.category, page: state.page + 1, pageSize });
      if (req !== state.req) return;
      state.page += 1;
      if (reset) listEl.replaceChildren();
      res.items.forEach((post) => listEl.append(card(post)));
      if (!listEl.children.length) listEl.replaceChildren(emptyState({
        title: 'No posts found', message: 'Try different keywords or another category.',
        action: el('button', { class: 'btn btn--ghost', type: 'button', onClick: clear }, 'Clear filters'),
      }));
      moreBtn.hidden = !res.hasMore;
      statusEl.textContent = res.total ? `Showing ${listEl.querySelectorAll('article').length} of ${res.total} posts.` : '';
    } catch {
      if (req !== state.req) return;
      if (reset) {
        listEl.replaceChildren(errorState({ message: 'We could not load the community feed. Check your connection and try again.', onRetry: () => load(true) }));
        statusEl.textContent = '';
      } else toast('Could not load more posts. Please try again.', 'error');
    } finally { if (req === state.req) moreBtn.disabled = false; }
  }

  let timer;
  searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = searchInput.value; load(true); }, 300);
  });
  searchInput.closest('form')?.addEventListener('submit', (event) => event.preventDefault());
  moreBtn.addEventListener('click', () => load(false));
  load(true);
}
