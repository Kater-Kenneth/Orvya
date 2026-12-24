// Public profile page: ?u=<username> or ?id=<uuid>. Shows ONLY public profile fields.
import { el, avatar, emptyState, errorState, icon } from './ui.js';
import { initAuth, authState, isAuthConfigured } from './auth.js';
import { fetchProfile } from './data-access/profiles.js';

const root = document.getElementById('profile-root');
const q = new URLSearchParams(location.search);

async function render() {
  if (!isAuthConfigured()) { root.replaceChildren(emptyState({ title: 'Profiles are switched off', message: 'Orvya is not connected to its database yet.' })); return; }
  await initAuth(); const me = authState().user;
  let id = q.get('id'); const username = q.get('u');
  if (!id && !username) { if (!me) { location.replace('login.html?reason=login_required&next=profile.html'); return; } id = me.id; }
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) { root.replaceChildren(notFound()); return; }
  const r = await fetchProfile({ id, username });
  if (!r.ok) { root.replaceChildren(errorState({ message: r.message, onRetry: render })); return; }
  if (!r.data) { root.replaceChildren(notFound()); return; }
  const p = r.data; document.title = `${p.display_name} · Orvya`;
  const joined = new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric' }).format(new Date(p.created_at));
  root.replaceChildren(el('section', { class: 'profile-head glass', 'aria-labelledby': 'p-name' }, avatar({ name: p.display_name, src: p.avatar_url ?? '', size: '6.5rem' }),
    el('div', { class: 'stack' }, el('h2', { class: 't-h1', id: 'p-name' }, p.display_name),
      p.username && el('p', { class: 't-muted' }, `@${p.username}`), p.headline && el('p', {}, p.headline),
      el('p', { class: 't-meta cluster' }, p.location && el('span', {}, icon('pin'), ` ${p.location}`), el('span', {}, `Joined ${joined}`)),
      me?.id === p.id && el('p', {}, el('a', { class: 'btn btn--ghost btn--sm', href: 'settings.html' }, 'Edit profile')))),
    el('section', { class: 'panel glass stack', 'aria-labelledby': 'about' }, el('h2', { class: 't-h3', id: 'about' }, 'About'),
      p.bio ? el('p', { class: 'pre-text' }, p.bio) : el('p', { class: 't-muted' }, 'No bio yet.')));
}
const notFound = () => emptyState({ title: 'Profile not found', message: 'That person may have changed their username, or the link is wrong.', action: el('a', { class: 'btn btn--ghost', href: 'index.html' }, 'Back to home') });
render();
