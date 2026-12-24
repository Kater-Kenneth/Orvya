// Homepage sections built from sample data: sidebar, opportunities (pastel cards), businesses (tiles), innovation (feature card), campus.
import { el, icon, skeleton, errorState, toast } from './ui.js';
import { fetchSidebar } from './sample/sample-data.js';
import { formatDay } from './format.js';
import { categoryTone, categoryLabel } from './taxonomy.js';

const sampleTag = () => el('span', { class: 'badge' }, 'Sample');
const head = (title, href, id) => el('div', { class: 'section-head' }, el('h2', { class: 't-h2', id }, title),
  el('div', { class: 'cluster' }, sampleTag(), el('a', { class: 'btn btn--ghost btn--sm', href, 'aria-label': `View all ${title.toLowerCase()}` }, 'View all')));
const emptyNote = () => el('p', { class: 't-muted t-small' }, 'Nothing to show yet.');
const inDays = (d) => new Date(Date.now() + d * 86400e3).toISOString();

const pastelCard = (o) => el('article', { class: `pastel-card pastel-${o.pastel}` },
  el('div', { class: 'pastel-card__top' }, el('span', { class: 'date-pill' }, `Apply by ${formatDay(inDays(o.deadlineDays))}`),
    el('button', { class: 'icon-btn icon-btn--white', type: 'button', 'aria-label': `Save ${o.title}`, onClick: () => toast('Sign in to save opportunities.', 'info') }, icon('bookmark'))),
  el('div', { class: 'pastel-card__body' }, el('div', {}, el('p', { class: 'pastel-card__provider' }, o.provider), el('h3', { class: 'pastel-card__title' }, o.title)),
    el('span', { class: 'logo-dot', 'aria-hidden': 'true' }, o.provider[0])),
  el('div', { class: 'tag-row' }, [o.type, o.arrangement, o.location].filter(Boolean).map((t) => el('span', { class: 'outline-tag' }, t))),
  el('div', { class: 'pastel-card__foot' }, el('span', { class: 't-small' }, 'Not yet reviewed'), el('a', { class: 'btn btn--dark btn--sm', href: 'opportunities.html' }, 'Details')));

const bizTile = (b) => el('a', { class: 'biz-tile', href: 'marketplace.html' },
  el('div', { class: `biz-tile__img tone-${b.tone}`, 'aria-hidden': 'true' }, b.name[0]),
  el('div', { class: 'biz-tile__meta' }, el('span', { class: 't-small t-muted' }, b.name), el('strong', {}, b.category), el('span', { class: 't-caption' }, b.location)));

const campusCard = (c) => el('article', { class: 'campus-card glass' },
  el('span', { class: 't-meta' }, formatDay(inDays(c.inDays))), el('h3', { class: 't-h3' }, c.title),
  el('div', { class: 'cluster' }, el('span', { class: `tag tone-${c.tone}` }, c.tag), el('span', { class: 't-small t-muted' }, c.org)));

const projectCard = (p, i) => el('article', { class: `project-card ${i % 2 ? 'project-card--dark' : 'project-card--violet'}` },
  el('div', { class: 'cluster' }, el('span', { class: 'tag tone-mint' }, p.sector), el('span', { class: 't-caption' }, `Stage: ${p.stage}`)),
  el('h3', { class: 't-h2' }, p.title), el('p', { class: 't-caption' }, 'Sample project · not reviewed or endorsed'));

const sidebarWidgets = (d) => [
  el('section', { class: 'widget glass stack', 'aria-labelledby': 'w-trending' }, el('div', { class: 'cluster cluster--between' }, el('h2', { class: 't-h3', id: 'w-trending' }, 'Trending discussions'), sampleTag()),
    d.trending.length ? el('ol', { class: 'widget__list', role: 'list' }, d.trending.map((t, i) => el('li', {}, el('a', { class: 'widget__item', href: 'community.html' },
      el('span', { class: `rank tone-${categoryTone(t.tag)}`, 'aria-hidden': 'true' }, String(i + 1)), el('div', {}, el('strong', {}, t.title), el('span', { class: 't-meta' }, categoryLabel(t.tag)))))) ) : emptyNote()),
  el('section', { class: 'widget glass stack', 'aria-labelledby': 'w-events' }, el('div', { class: 'cluster cluster--between' }, el('h2', { class: 't-h3', id: 'w-events' }, 'Upcoming events'), sampleTag()),
    d.events.length ? el('div', { class: 'stack' }, d.events.map((e) => el('a', { class: 'event-item widget__item', href: 'campus.html' },
      el('div', {}, el('span', { class: 't-meta' }, formatDay(e.at)), el('strong', {}, e.title), el('span', { class: 't-caption' }, e.venue)), el('span', { class: `tag tone-${e.tone}` }, e.tag)))) : emptyNote()),
  el('aside', { class: 'sponsor-card', 'aria-label': 'Sponsored' }, el('span', { class: 'sponsored-label' }, 'Sponsored'),
    el('h2', { class: 't-h3' }, d.sponsored.headline), el('p', { class: 't-small' }, d.sponsored.body), el('a', { class: 'btn btn--dark btn--sm', href: 'contact.html' }, 'Advertise with us')),
];

export async function mountWidgets({ sidebarEl, oppsEl, bizEl, innoEl, campusEl }) {
  const hosts = [sidebarEl, oppsEl, bizEl, innoEl, campusEl];
  const draw = async () => {
    sidebarEl.replaceChildren(el('div', { class: 'widget glass' }, skeleton(3)));
    for (const h of [oppsEl, bizEl, innoEl, campusEl]) h.replaceChildren(el('div', { class: 'widget glass' }, skeleton(3)));
    try {
      const d = await fetchSidebar();
      sidebarEl.replaceChildren(...sidebarWidgets(d));
      oppsEl.replaceChildren(head('Latest opportunities', 'opportunities.html', 'h-opps'), d.opportunities.length ? el('div', { class: 'grid grid--3' }, d.opportunities.map(pastelCard)) : emptyNote());
      bizEl.replaceChildren(head('Featured local businesses', 'marketplace.html', 'h-biz'), d.businesses.length ? el('div', { class: 'grid grid--auto biz-grid' }, d.businesses.map(bizTile)) : emptyNote());
      innoEl.replaceChildren(el('div', { class: 'feature' }, head('Innovation showcase', 'innovation.html', 'h-inno'),
        d.innovation.length ? el('div', { class: 'feature__grid' }, d.innovation.map(projectCard)) : emptyNote()));
      campusEl.replaceChildren(head('Campus updates', 'campus.html', 'h-campus'), d.campus.length ? el('div', { class: 'grid grid--3' }, d.campus.map(campusCard)) : emptyNote());
    } catch {
      hosts.forEach((h, i) => h.replaceChildren(i === 0 ? errorState({ message: 'Highlights could not be loaded.', onRetry: draw }) : ''));
    }
  };
  await draw();
}
