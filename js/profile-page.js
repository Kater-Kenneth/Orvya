// Public profile page: ?u=<username> or ?id=<uuid>. Shows ONLY public profile fields.
import { el, avatar, emptyState, errorState, icon } from './ui.js';
import { initAuth, authState, isAuthConfigured } from './auth.js';
import { fetchProfile, fetchFollowStats } from './data-access/profiles.js';
import { followToggle } from './follow-toggle.js';

const root = document.getElementById('profile-root');
const q = new URLSearchParams(location.search);

async function render() {
  if (!isAuthConfigured()) { root.replaceChildren(emptyState({ title: 'Profiles are switched off', message: 'Orvya is not connected to its database yet.' })); return; }
  await initAuth(); const me = authState().user;
  let id = q.get('id'); const username = q.get('u');
  if (!id && !username) { if (!me) { location.replace('login.html?reason=login_required&next=profile.html'); return; } id = me.id; }
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) { root.replaceChildren(notFound()); return; }
  let r;
  try { r = await fetchProfile({ id, username }); }
  catch { root.replaceChildren(errorState({ message: 'We could not load this profile. Check your connection and try again.', onRetry: render })); return; }
  if (!r.ok) { root.replaceChildren(errorState({ message: r.message, onRetry: render })); return; }
  if (!r.data) { root.replaceChildren(notFound()); return; }
  const p = r.data; document.title = `${p.display_name} · Orvya`;
  try {
    const stats = await fetchFollowStats(p.id, me?.id || null);
    const joined = new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric' }).format(new Date(p.created_at));
    const followersLink = el('a', { class: 'connection-count', href: `followers.html?profile=${encodeURIComponent(p.id)}&tab=followers` }, `${stats.followers.toLocaleString()} followers`);
    const followingLink = el('a', { class: 'connection-count', href: `followers.html?profile=${encodeURIComponent(p.id)}&tab=following` }, `${stats.following.toLocaleString()} following`);
    const syncCounts = () => {
      followersLink.textContent = `${stats.followers.toLocaleString()} followers`;
      followingLink.textContent = `${stats.following.toLocaleString()} following`;
    };
    const followButton = me?.id !== p.id && followToggle(p, stats.isFollowing);
    document.addEventListener('orvya:follow', (event) => {
      if (event.detail.profileId !== p.id) return;
      stats.isFollowing = event.detail.following;
      if (event.detail.stats) {
        stats.followers = event.detail.stats.followers;
        stats.following = event.detail.stats.following;
      } else {
        stats.followers = Math.max(0, stats.followers + (event.detail.following ? 1 : -1));
      }
      syncCounts();
    });
    root.replaceChildren(el('section', { class: 'profile-head glass', 'aria-labelledby': 'p-name' }, avatar({ name: p.display_name, src: p.avatar_url ?? '', size: '6.5rem' }),
      el('div', { class: 'stack' },
        el('div', { class: 'cluster' }, el('h2', { class: 't-h1', id: 'p-name' }, p.display_name),
          p.is_verified && el('span', { class: 'badge badge--info', 'aria-label': 'Verified account' }, 'Verified')),
        p.username && el('p', { class: 't-muted' }, `@${p.username}`), p.headline && el('p', {}, p.headline),
        el('p', { class: 't-meta cluster' }, p.location && el('span', {}, icon('pin'), ` ${p.location}`), el('span', {}, `Joined ${joined}`)),
        el('p', { class: 'cluster' },
          followersLink, followingLink,
          followButton,
          me?.id !== p.id && el('a', { class: 'btn btn--ghost btn--sm', href: `chats.html?to=${encodeURIComponent(p.id)}` }, 'Message')),
        me?.id === p.id && el('p', {}, el('a', { class: 'btn btn--ghost btn--sm', href: 'settings.html' }, 'Edit profile')))),
      el('section', { class: 'panel glass stack', 'aria-labelledby': 'about' }, el('h2', { class: 't-h3', id: 'about' }, 'About'),
        p.bio ? el('p', { class: 'pre-text' }, p.bio) : el('p', { class: 't-muted' }, 'No bio yet.')));
  } catch {
    root.replaceChildren(errorState({ message: 'We could not load follower details. Check your connection and try again.', onRetry: render }));
  }
}
const notFound = () => emptyState({ title: 'Profile not found', message: 'That person may have changed their username, or the link is wrong.', action: el('a', { class: 'btn btn--ghost', href: 'index.html' }, 'Back to home') });
render();
