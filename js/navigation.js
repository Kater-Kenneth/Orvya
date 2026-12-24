// Shared site shell: floating pill header, mobile drawer, floating bottom navigation, footer. Mounted on every page by app.js.
import { el, icon, avatar, initDropdown, toast } from './ui.js';
import { signOut } from './auth.js';
import { BRAND, logoMark } from './brand.js';
import { HOME, MODULES, AUTH, FOOTER_LINKS, BOTTOM_NAV } from './nav-config.js';

// Works with plain files and with "clean URL" servers that drop the .html extension.
const norm = (s) => (s || '').replace(/\.html$/, '') || 'index';
const currentPage = () => norm(location.pathname.split('/').pop());
const isCurrent = (href) => norm(href) === currentPage();

const link = (item, cls, { dot = false, withIcon = false } = {}) => el('a', { class: cls, href: item.href, 'aria-current': isCurrent(item.href) ? 'page' : null },
  dot && el('span', { class: `icon-dot tone-${item.tone}`, 'aria-hidden': 'true' }, icon(item.icon)), withIcon && icon(item.icon), withIcon ? el('span', { class: 'label' }, item.label) : item.label);

function searchForm(id) {
  const q = new URLSearchParams(location.search).get('q') || '';
  const input = el('input', { class: 'control', id, type: 'search', name: 'q', placeholder: 'Search Orvya…', autocomplete: 'off', maxlength: 100 });
  input.value = currentPage() === 'search' ? q : '';
  return el('form', { class: 'search-field', role: 'search', action: AUTH.search, method: 'get' }, icon('search'), el('label', { class: 'sr-only', for: id }, 'Search Orvya'), input);
}

// Signed-out visitors see Log in / Sign up; signed-in people see the bell and an account menu. Re-rendered on every 'orvya:auth' event.
const protectedPage = () => document.body.dataset.protected === 'true';
async function doLogout() {
  await signOut();
  if (protectedPage()) location.replace('login.html?reason=signed_out'); else toast('You have been signed out.', 'info');
}
function accountControls(st) {
  if (!st.user) return [el('a', { class: 'btn btn--ghost btn--sm desktop-only', href: AUTH.login }, 'Log in'), el('a', { class: 'btn btn--sm desktop-only', href: AUTH.register }, 'Sign up')];
  const name = st.profile?.display_name ?? 'Your account';
  const profileHref = st.profile?.username ? `${AUTH.profile}?u=${encodeURIComponent(st.profile.username)}` : AUTH.profile;
  const menu = el('div', { class: 'dropdown account-menu' },
    el('button', { type: 'button', 'data-dropdown-toggle': '', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `Account menu for ${name}` }, avatar({ name, src: st.profile?.avatar_url ?? '', size: '2.6rem' })),
    el('div', { class: 'dropdown__menu', role: 'menu', hidden: true },
      el('p', { class: 't-caption account-menu__name' }, name),
      el('a', { class: 'dropdown__item', role: 'menuitem', href: profileHref }, 'View profile'),
      el('a', { class: 'dropdown__item', role: 'menuitem', href: AUTH.settings }, 'Settings'),
      el('button', { class: 'dropdown__item', role: 'menuitem', type: 'button', onClick: doLogout }, 'Log out')));
  initDropdown(menu);
  return [el('a', { class: 'icon-btn', href: AUTH.notifications, 'aria-label': 'Notifications' }, icon('bell')), menu];
}
function drawerAccount(st) {
  if (!st.user) return [el('a', { class: 'btn', href: AUTH.register }, 'Sign up'), el('a', { class: 'btn btn--ghost', href: AUTH.login }, 'Log in')];
  return [el('a', { class: 'btn btn--ghost', href: AUTH.profile }, 'View profile'), el('a', { class: 'btn btn--ghost', href: AUTH.settings }, 'Settings'), el('button', { class: 'btn', type: 'button', onClick: doLogout }, 'Log out')];
}

function buildHeader({ openDrawer }) {
  const mobileSearch = el('div', { class: 'container mobile-search', id: 'mobile-search', hidden: true }, searchForm('search-mobile'));
  const searchToggle = el('button', { class: 'icon-btn mobile-only', type: 'button', 'aria-label': 'Search', 'aria-expanded': 'false', 'aria-controls': 'mobile-search',
    onClick: (e) => { const open = mobileSearch.hidden; mobileSearch.hidden = !open; e.currentTarget.setAttribute('aria-expanded', String(open)); if (open) mobileSearch.querySelector('input').focus(); } }, icon('search'));
  const themeBtn = el('button', { class: 'icon-btn', type: 'button', 'data-theme-toggle': '', 'aria-pressed': 'false' }, icon('sun'), icon('moon'));
  themeBtn.children[0].classList.add('i-sun'); themeBtn.children[1].classList.add('i-moon');
  const menuBtn = el('button', { class: 'icon-btn mobile-only', type: 'button', 'aria-label': 'Open menu', onClick: openDrawer }, icon('menu'));
  const slot = el('div', { class: 'account-slot', id: 'account-slot' }, accountControls({ user: null }));
  return el('header', { class: 'site-header' }, el('div', { class: 'container' },
    el('div', { class: 'site-header__bar glass' },
      el('a', { class: 'brand', href: HOME.href, 'aria-label': `${BRAND.name}, powered by ${BRAND.poweredBy}, home` },
        el('span', { class: 'brand__mark' }, logoMark()),
        el('span', { class: 'brand__text' }, el('strong', {}, BRAND.name), el('small', {}, `Powered by ${BRAND.poweredBy}`))),
      el('nav', { class: 'primary-nav desktop-only', 'aria-label': 'Primary' }, MODULES.map((m) => link(m, 'nav-link'))),
      el('div', { class: 'desktop-only header-search' }, searchForm('search-desktop')),
      el('div', { class: 'site-header__actions' }, searchToggle, themeBtn, slot, menuBtn)),
    mobileSearch));
}

function buildDrawer() {
  const dialog = el('dialog', { class: 'drawer', 'aria-label': 'Menu' });
  const close = () => dialog.close();
  dialog.append(
    el('div', { class: 'cluster cluster--between' }, el('strong', {}, BRAND.name), el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close menu', onClick: close }, icon('close'))),
    el('nav', { class: 'drawer__nav', 'aria-label': 'Mobile' }, [{ ...HOME, tone: 'lime' }, ...MODULES].map((m) => link(m, 'nav-link', { dot: true }))),
    el('hr'),
    el('div', { class: 'stack', id: 'drawer-account' }, drawerAccount({ user: null })),
    el('p', { class: 't-caption' }, `Powered by ${BRAND.poweredBy}`));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  return dialog;
}

const buildBottomNav = (openDrawer) => el('nav', { class: 'bottom-nav glass', 'aria-label': 'Quick navigation' },
  BOTTOM_NAV.map((m) => link(m, 'bottom-nav__item', { withIcon: true })),
  el('button', { class: 'bottom-nav__item', type: 'button', onClick: openDrawer, 'aria-haspopup': 'dialog' }, icon('menu'), el('span', { class: 'label' }, 'More')));

const buildFooter = () => el('footer', { class: 'site-footer' }, el('div', { class: 'container stack' },
  el('nav', { class: 'cluster', 'aria-label': 'Footer' }, FOOTER_LINKS.map((l) => el('a', { class: 't-small', href: l.href }, l.label))),
  el('p', { class: 't-caption' }, `© ${new Date().getFullYear()} ${BRAND.name} · Powered by ${BRAND.poweredBy}`)));

export function mountShell() {
  if (document.body.dataset.shell === 'off' || document.querySelector('.site-header')) return;
  const drawer = buildDrawer();
  const openDrawer = () => (drawer.showModal ? drawer.showModal() : drawer.setAttribute('open', ''));
  const banner = el('div', { class: 'site-alert', role: 'status', hidden: true });
  document.body.prepend(el('a', { class: 'skip-link', href: '#main' }, 'Skip to content'), buildHeader({ openDrawer }), banner);
  document.body.append(buildFooter(), buildBottomNav(openDrawer), drawer);
  document.addEventListener('orvya:auth', (e) => {
    const st = e.detail;
    document.getElementById('account-slot').replaceChildren(...accountControls(st));
    document.getElementById('drawer-account').replaceChildren(...drawerAccount(st));
    banner.hidden = !st.restriction;   // a suspended person is told why; they can still read Orvya
    banner.textContent = st.restriction ? `Your account is restricted (${st.restriction.reason}). You can read Orvya, but posting and editing are turned off. Contact support to appeal.` : '';
  });
}
