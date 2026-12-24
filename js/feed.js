// Community feed rendering + behaviour. Data comes from a fetch function so Supabase can replace the sample source later.
import { el, icon, avatar, skeleton, emptyState, errorState, toast, openModal, initDropdown } from './ui.js';
import { fetchPosts } from './sample/sample-data.js';
import { CATEGORIES, categoryLabel, categoryTone, categoryIsReviewed } from './taxonomy.js';
import { timeAgo } from './format.js';

const needSignIn = (verb) => toast(`Sign in to ${verb}.`, 'info'); // replaced by real auth checks in Milestone 4/5
const REACTIONS = [['like', '👍', 'Like'], ['love', '❤️', 'Love'], ['celebrate', '🎉', 'Celebrate'], ['insightful', '💡', 'Insightful']];   // ids match the database

async function sharePost(post) {
  const url = `${location.origin}${location.pathname}#post-${post.id}`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Orvya', url }); return; }
    await navigator.clipboard.writeText(url); toast('Link copied.', 'success');
  } catch (e) { if (e?.name !== 'AbortError') toast('Could not share. Copy the address from your browser instead.', 'error'); }
}
const reportPost = () => openModal({ title: 'Report this post',
  body: 'Reporting needs an account so moderators can follow up. Sign in to report. If someone is in immediate danger, contact local emergency services.',
  actions: [{ label: 'Report Abuse page', class: 'btn--ghost', onClick: () => { location.href = 'report.html'; } }, { label: 'Close', onClick: (c) => c() }] });

export function renderPostCard(post) {
  const menu = el('div', { class: 'dropdown' },
    el('button', { class: 'icon-btn', type: 'button', 'data-dropdown-toggle': '', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `More options for post by ${post.author}` }, icon('more')),
    el('div', { class: 'dropdown__menu', role: 'menu', hidden: true },
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => needSignIn('save posts') }, 'Save'),
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => sharePost(post) }, 'Share'),
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: reportPost }, 'Report')));
  const tone = categoryTone(post.category);
  const card = el('article', { class: 'post glass', id: `post-${post.id}`, 'aria-label': `Post by ${post.author}` },
    el('header', { class: 'post__head' },
      el('div', { class: 'post__who' }, el('strong', {}, post.author), el('span', { class: 't-meta' }, el('time', { datetime: post.at }, timeAgo(post.at)), ' · ', post.location)),
      avatar({ name: post.author }), menu),
    post.media && el('div', { class: `post__media tone-${post.media.tone}`, role: 'img', 'aria-label': `Sample image: ${post.media.label}` }, post.media.label),
    el('p', { class: 'post__body' }, post.content),
    el('div', { class: 'post__tags' },
      post.sponsored ? el('span', { class: 'sponsored-label' }, 'Sponsored') : el('span', { class: `tag tone-${tone}` }, categoryLabel(post.category)),
      el('span', { class: 't-caption' }, 'Sample content')),
    el('div', { class: 'post__actions' },
      REACTIONS.map(([id, emoji, label]) => el('button', { class: 'reaction', type: 'button', 'data-reaction': id, 'aria-label': `${label} post by ${post.author}`, onClick: () => needSignIn(`${label.toLowerCase()} posts`) }, emoji)),
      el('button', { class: 'comment-input', type: 'button', 'aria-label': `Write a comment on post by ${post.author}`, onClick: () => needSignIn('comment') }, 'Write a comment…')));
  initDropdown(menu);
  return card;
}

/** The "share something" bar. Opening it needs an account, so it explains that honestly until Milestone 4/5. */
export function mountComposer(button) {
  button.addEventListener('click', () => openModal({ title: 'Share with your city',
    body: 'Posting needs an Orvya account. Sign in or create one to share news, questions and ideas with Makurdi.',
    actions: [{ label: 'Log in', class: 'btn--ghost', onClick: () => { location.href = 'login.html'; } }, { label: 'Create account', onClick: () => { location.href = 'register.html'; } }] }));
}

const skeletonCards = () => { const f = document.createDocumentFragment(); for (let i = 0; i < 3; i++) f.append(el('div', { class: 'glass post' }, skeleton(3))); return f; };

export function mountFeed({ listEl, chipsEl, searchInput, moreBtn, statusEl, noteEl, pageSize = 6 }) {
  const state = { q: '', category: 'all', page: 0, req: 0 };
  const ids = ['all', ...CATEGORIES.map((c) => c.id)];
  const chips = ids.map((id) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(id === 'all'), onClick: () => { state.category = id; syncChips(); load(true); } }, id === 'all' ? 'All' : categoryLabel(id)));
  chipsEl.replaceChildren(...chips);
  // Categories that need review (Politics by default) explain how they work, in neutral terms: we review behaviour, never opinions.
  const syncNote = () => {
    if (!noteEl) return; const on = categoryIsReviewed(state.category); noteEl.hidden = !on;
    if (on) noteEl.replaceChildren(el('span', {}, `Posts in ${categoryLabel(state.category)} are checked by moderators before they appear. We review how people behave (respect, accuracy, no threats or impersonation), never which side they take. `), el('a', { href: 'guidelines.html' }, 'Read the guidelines'));
  };
  const syncChips = () => { chips.forEach((b, i) => b.setAttribute('aria-pressed', String(ids[i] === state.category))); syncNote(); };
  const clearFilters = () => { state.q = ''; state.category = 'all'; searchInput.value = ''; syncChips(); load(true); };

  async function load(reset) {
    const req = ++state.req;
    if (reset) { state.page = 0; listEl.classList.remove('masonry'); listEl.replaceChildren(skeletonCards()); moreBtn.hidden = true; statusEl.textContent = 'Loading posts…'; }
    moreBtn.disabled = true;
    try {
      const res = await fetchPosts({ q: state.q, category: state.category, page: state.page + 1, pageSize });
      if (req !== state.req) return; // a newer request replaced this one
      state.page += 1;
      if (reset) listEl.replaceChildren();
      if (res.items.length || listEl.children.length) listEl.classList.add('masonry');
      res.items.forEach((p) => listEl.append(renderPostCard(p)));
      if (!listEl.children.length) { listEl.classList.remove('masonry'); listEl.replaceChildren(emptyState({ title: 'No posts found', message: 'Try different keywords or another category.', action: el('button', { class: 'btn btn--ghost', type: 'button', onClick: clearFilters }, 'Clear filters') })); }
      moreBtn.hidden = !res.hasMore;
      statusEl.textContent = res.total ? `Showing ${listEl.querySelectorAll('article').length} of ${res.total} sample posts.` : '';
    } catch {
      if (req !== state.req) return;
      if (reset) { listEl.classList.remove('masonry'); listEl.replaceChildren(errorState({ message: 'We could not load posts. Check your connection and try again.', onRetry: () => load(true) })); statusEl.textContent = ''; }
      else toast('Could not load more posts. Please try again.', 'error');
    } finally { if (req === state.req) moreBtn.disabled = false; }
  }

  let timer; searchInput.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.q = searchInput.value; load(true); }, 250); });
  searchInput.closest('form')?.addEventListener('submit', (e) => e.preventDefault());
  moreBtn.addEventListener('click', () => load(false));
  load(true);
}
