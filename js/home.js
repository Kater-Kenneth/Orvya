import { mountFeed, mountComposer } from './feed.js';
import { mountWidgets } from './widgets.js';
import { mountRealHomeFeed } from './home-feed.js';
import { isAuthConfigured } from './auth.js';

const $ = (id) => document.getElementById(id);
const feedArgs = {
  listEl: $('feed-list'), chipsEl: $('chips'), searchInput: $('feed-search'),
  moreBtn: $('feed-more'), statusEl: $('feed-status'), noteEl: $('category-note'),
};

if (isAuthConfigured()) {
  // Live community data. Other homepage modules remain clearly marked samples until their milestones.
  const banner = document.querySelector('.sample-banner');
  if (banner) banner.textContent = 'The community feed is live. Opportunities, businesses, campus and innovation below are sample highlights until their milestones.';
  $('composer')?.addEventListener('click', () => { location.href = 'community.html'; });
  mountRealHomeFeed(feedArgs);
} else {
  mountComposer($('composer'));
  mountFeed(feedArgs);
}
mountWidgets({ sidebarEl: $('sidebar'), oppsEl: $('sec-opps'), bizEl: $('sec-biz'), innoEl: $('sec-inno'), campusEl: $('sec-campus') });
