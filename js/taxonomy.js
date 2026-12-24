// Post categories. ids MATCH the database CHECK constraint on posts.category (migrations 0003 + 0009).
// `reviewed: true` is only the DEFAULT shown in sample UI; the live setting is public.category_settings.requires_review in the database.
export const CATEGORIES = [
  { id: 'community_news', label: 'Community news', tone: 'lime' }, { id: 'general', label: 'General discussion', tone: 'cyan' },
  { id: 'business', label: 'Business', tone: 'amber' }, { id: 'education', label: 'Education', tone: 'violet' },
  { id: 'technology', label: 'Technology', tone: 'mint' }, { id: 'sports', label: 'Sports', tone: 'coral' },
  { id: 'entertainment', label: 'Entertainment', tone: 'pink' }, { id: 'events', label: 'Events', tone: 'amber' },
  { id: 'announcements', label: 'Public announcements', tone: 'lime' }, { id: 'politics', label: 'Politics', tone: 'sky', reviewed: true },
  { id: 'campus', label: 'Campus', tone: 'pink' },
  { id: 'opportunities', label: 'Opportunities', tone: 'mint' },
];
const byId = new Map(CATEGORIES.map((c) => [c.id, c]));
export const categoryLabel = (id) => byId.get(id)?.label ?? 'General discussion';
export const categoryTone = (id) => byId.get(id)?.tone ?? 'cyan';
export const categoryIsReviewed = (id) => byId.get(id)?.reviewed === true;
