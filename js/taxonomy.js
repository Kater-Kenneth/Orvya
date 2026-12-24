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

const CATEGORY_CUES = [
  ['politics', ['politics', 'election', 'government', 'governor', 'senator', 'assembly', 'policy', 'voting', 'civic']],
  ['opportunities', ['job', 'jobs', 'vacancy', 'grant', 'internship', 'hiring', 'career', 'application']],
  ['education', ['school', 'student', 'university', 'college', 'exam', 'education', 'classroom', 'learning', 'scholarship']],
  ['campus', ['campus', 'lecture', 'hostel', 'student union', 'semester']],
  ['technology', ['technology', 'tech', 'software', 'programming', 'startup', 'digital', 'computer', 'app']],
  ['sports', ['sports', 'football', 'soccer', 'basketball', 'match', 'team', 'tournament', 'athlete']],
  ['entertainment', ['music', 'concert', 'movie', 'film', 'art', 'comedy', 'entertainment', 'performance']],
  ['events', ['event', 'festival', 'conference', 'meetup', 'workshop', 'celebration']],
  ['business', ['business', 'market', 'customer', 'sales', 'product', 'service', 'shop', 'entrepreneur']],
  ['community_news', ['community', 'neighborhood', 'road', 'water', 'power', 'local news', 'public notice']],
  ['announcements', ['announcement', 'notice', 'reminder', 'official update']],
];

/** Assigns the strongest matching topic from post text; ties use the cue order above. */
export function classifyPostCategory(content = '') {
  const text = String(content).toLocaleLowerCase().normalize('NFKC');
  let bestCategory = 'general';
  let bestScore = 0;
  for (const [category, cues] of CATEGORY_CUES) {
    const score = cues.reduce((total, cue) => {
      const escaped = cue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return total + (new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'u').test(text) ? 1 : 0);
    }, 0);
    if (score > bestScore) { bestCategory = category; bestScore = score; }
  }
  return bestCategory;
}
