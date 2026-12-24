// Politics section rendering + behaviour. Sample-only until the feed is wired
// to Supabase in Milestone 5. All content is created with text nodes by el().
import { el, icon, avatar, skeleton, emptyState, errorState, toast, openModal, initDropdown } from './ui.js';
import { POLITICS_TOPICS, topicLabel, fetchPoliticsPosts } from './sample/politics-data.js';
import { timeAgo } from './format.js';

const REACTIONS = [['like', '👍', 'Like'], ['love', '❤️', 'Love'], ['celebrate', '🎉', 'Celebrate'], ['insightful', '💡', 'Insightful']];

async function sharePost(post) {
  const url = `${location.origin}${location.pathname}#post-${post.id}`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Orvya · Politics', url }); return; }
    await navigator.clipboard.writeText(url); toast('Link copied.', 'success');
  } catch (e) {
    if (e?.name !== 'AbortError') toast('Could not share. Copy the address from your browser instead.', 'error');
  }
}

function reportPost() {
  openModal({
    title: 'Report this Politics post',
    body: 'Reporting needs an account so moderators can follow up. You can report misinformation, hate or violence, impersonation, privacy leaks and other rule breaks. If someone is in immediate danger, contact local emergency services.',
    actions: [
      { label: 'Report Abuse page', class: 'btn--ghost', onClick: () => { location.href = 'report.html'; } },
      { label: 'Close', onClick: (close) => close() },
    ],
  });
}

export function renderPoliticsCard(post) {
  const menu = el('div', { class: 'dropdown' },
    el('button', { class: 'icon-btn', type: 'button', 'data-dropdown-toggle': '', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `More options for sample Politics post by ${post.author}` }, icon('more')),
    el('div', { class: 'dropdown__menu', role: 'menu', hidden: true },
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => toast('Sign in to save Politics posts.', 'info') }, 'Save'),
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: () => sharePost(post) }, 'Share'),
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: reportPost }, 'Report')));

  const card = el('article', { class: 'post glass politics-card', id: `post-${post.id}`, 'aria-label': `Sample Politics post by ${post.author}` },
    el('header', { class: 'post__head' },
      el('div', { class: 'post__who' }, el('strong', {}, post.author),
        el('span', { class: 't-meta' }, el('time', { datetime: post.at }, timeAgo(post.at)), ' · ', post.location)),
      avatar({ name: post.author }), menu),
    el('p', { class: 'post__body' }, post.content),
    el('div', { class: 'post__tags' },
      el('span', { class: 'tag tone-sky' }, topicLabel(post.topic)),
      el('span', { class: 't-caption' }, 'Sample content · not published')),
    el('div', { class: 'post__actions' },
      REACTIONS.map(([id, emoji, label]) => el('button', {
        class: 'reaction', type: 'button', 'data-reaction': id,
        'aria-label': `${label} sample Politics post by ${post.author}`,
        onClick: () => toast('Sign in to react to Politics posts.', 'info'),
      }, emoji)),
      el('button', {
        class: 'comment-input', type: 'button',
        'aria-label': `Write a comment on sample Politics post by ${post.author}`,
        onClick: () => toast('Sign in to comment on Politics posts.', 'info'),
      }, 'Write a comment…')));
  initDropdown(menu);
  return card;
}

/** Posting is not connected yet. Explain that honestly instead of pretending. */
export function mountPoliticsComposer(button) {
  button?.addEventListener('click', () => openModal({
    title: 'Share a Politics post',
    body: 'Posting from this page is not connected yet. This page shows sample content only. When posting is enabled, Politics posts will be held for moderator review before they appear. We review how people behave — respect, accuracy, no threats or impersonation — never which side they take.',
    actions: [
      { label: 'Read guidelines', class: 'btn--ghost', onClick: () => { location.href = 'guidelines.html'; } },
      { label: 'Close', onClick: (close) => close() },
    ],
  }));
}

export function mountPoliticsFeed({ listEl, chipsEl, searchInput, moreBtn, statusEl, pageSize = 4 }) {
  const state = { q: '', topic: 'all', page: 0, req: 0 };
  const ids = ['all', ...POLITICS_TOPICS.map((topic) => topic.id)];
  const chips = ids.map((id) => el('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(id === 'all'),
    onClick: () => { state.topic = id; syncChips(); load(true); },
  }, id === 'all' ? 'All topics' : topicLabel(id)));
  chipsEl.replaceChildren(...chips);
  const syncChips = () => chips.forEach((chip, index) => chip.setAttribute('aria-pressed', String(ids[index] === state.topic)));

  const clearFilters = () => {
    state.q = ''; state.topic = 'all'; searchInput.value = ''; syncChips(); load(true);
  };

  async function load(reset) {
    const req = ++state.req;
    if (reset) {
      state.page = 0;
      listEl.replaceChildren(...Array.from({ length: 3 }, () => el('div', { class: 'glass post' }, skeleton(3))));
      moreBtn.hidden = true;
      statusEl.textContent = 'Loading Politics posts…';
    }
    moreBtn.disabled = true;
    try {
      const res = await fetchPoliticsPosts({ q: state.q, topic: state.topic, page: state.page + 1, pageSize });
      if (req !== state.req) return; // a newer request replaced this one
      state.page += 1;
      if (reset) listEl.replaceChildren();
      res.items.forEach((post) => listEl.append(renderPoliticsCard(post)));
      if (!listEl.children.length) {
        listEl.replaceChildren(emptyState({
          title: 'No Politics posts found',
          message: 'Try different keywords or another topic.',
          action: el('button', { class: 'btn btn--ghost', type: 'button', onClick: clearFilters }, 'Clear filters'),
        }));
      }
      moreBtn.hidden = !res.hasMore;
      statusEl.textContent = res.total ? `Showing ${listEl.querySelectorAll('article').length} of ${res.total} sample Politics posts.` : '';
    } catch {
      if (req !== state.req) return;
      if (reset) {
        listEl.replaceChildren(errorState({
          message: 'We could not load Politics posts. Check your connection and try again.',
          onRetry: () => load(true),
        }));
        statusEl.textContent = '';
      } else {
        toast('Could not load more Politics posts. Please try again.', 'error');
      }
    } finally {
      if (req === state.req) moreBtn.disabled = false;
    }
  }

  let timer;
  searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = searchInput.value; load(true); }, 250);
  });
  searchInput.closest('form')?.addEventListener('submit', (event) => event.preventDefault());
  moreBtn.addEventListener('click', () => load(false));
  load(true);
}

// Self-initialise only when the page actually contains the Politics feed.
if (typeof document !== 'undefined') {
  const listEl = document.getElementById('politics-list');
  if (listEl) {
    mountPoliticsComposer(document.getElementById('politics-composer'));
    mountPoliticsFeed({
      listEl,
      chipsEl: document.getElementById('politics-chips'),
      searchInput: document.getElementById('politics-search'),
      moreBtn: document.getElementById('politics-more'),
      statusEl: document.getElementById('politics-status'),
    });
  }
}
