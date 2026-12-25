import { el, avatar, emptyState, errorState } from './ui.js';
import { initAuth } from './auth.js';
import { fetchProfile, fetchProfileConnections } from './data-access/profiles.js';

const root = document.getElementById('connections-root');
const params = new URLSearchParams(location.search);
const profileHref = (profile) => profile.username
  ? `profile.html?u=${encodeURIComponent(profile.username)}`
  : `profile.html?id=${encodeURIComponent(profile.id)}`;

async function render() {
  const profileId = params.get('profile');
  const direction = params.get('tab') === 'following' ? 'following' : 'followers';
  if (!profileId || !/^[0-9a-f-]{36}$/i.test(profileId)) {
    root.replaceChildren(emptyState({ title: 'Choose a profile', message: 'Open a member profile to see their followers and following.' }));
    return;
  }
  await initAuth();
  try {
    const profileResult = await fetchProfile({ id: profileId });
    if (!profileResult.ok) { root.replaceChildren(errorState({ message: profileResult.message, onRetry: render })); return; }
    if (!profileResult.data) { root.replaceChildren(emptyState({ title: 'Profile not found', message: 'That member profile is no longer available.' })); return; }
    const profile = profileResult.data;
    const entries = await fetchProfileConnections(profile.id, direction);
    const tabs = el('nav', { class: 'connection-tabs', 'aria-label': 'Profile connections' },
      el('a', { class: direction === 'followers' ? 'btn btn--sm' : 'btn btn--sm btn--ghost', href: `followers.html?profile=${encodeURIComponent(profile.id)}&tab=followers`, 'aria-current': direction === 'followers' ? 'page' : null }, 'Followers'),
      el('a', { class: direction === 'following' ? 'btn btn--sm' : 'btn btn--sm btn--ghost', href: `followers.html?profile=${encodeURIComponent(profile.id)}&tab=following`, 'aria-current': direction === 'following' ? 'page' : null }, 'Following'));
    const rows = entries.map((person) => el('article', { class: 'connection-card glass' },
      avatar({ name: person.display_name, src: person.avatar_url || '' }),
      el('div', { class: 'stack connection-card__info' },
        el('a', { class: 'post__author', href: profileHref(person) }, person.display_name),
        person.username && el('span', { class: 't-meta' }, `@${person.username}`),
        person.headline && el('span', { class: 't-caption' }, person.headline)),
      el('a', { class: 'btn btn--ghost btn--sm', href: profileHref(person) }, 'View profile')));
    root.replaceChildren(
      el('section', { class: 'connections-head glass' }, avatar({ name: profile.display_name, src: profile.avatar_url || '', size: '3.5rem' }),
        el('div', { class: 'stack' }, el('h2', { class: 't-h2' }, `${profile.display_name}: ${direction}`),
          profile.username && el('a', { class: 't-meta', href: profileHref(profile) }, `@${profile.username}`))),
      tabs,
      rows.length ? el('div', { class: 'connection-list' }, rows)
        : emptyState({ title: direction === 'followers' ? 'No followers yet' : 'Not following anyone yet', message: 'When there are connections, they will appear here.' }));
  } catch {
    root.replaceChildren(errorState({ message: 'Could not load this connection list. Check your connection and try again.', onRetry: render }));
  }
}

render();
