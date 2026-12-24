// SAMPLE DATA ONLY. Isolated here so it can be deleted when Supabase is connected (Milestone 5+).
// All names are fictional. There are deliberately NO like/comment/view counts and NO money figures:
// fake engagement or funding must never look like real analytics.
// Dev flag for testing UI states: add ?state=error | empty | loading to the page URL.
import { CATEGORIES } from '../taxonomy.js';

const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const inDays = (d) => new Date(Date.now() + d * 86400e3).toISOString();

export const POSTS = [
  { id: 's1', author: 'Terna A.', category: 'community_news', location: 'Makurdi', at: ago(2), content: 'Road repair works continue near the High Level roundabout this week. Plan extra travel time in the mornings.', media: { tone: 'lime', label: 'Road works near High Level' } },
  { id: 's2', author: 'Sample Sponsor', category: 'business', location: 'Makurdi', at: ago(3), sponsored: true, content: 'Sponsored placement preview: this is how a clearly labelled paid promotion will appear in the feed.' },
  { id: 's3', author: 'Doosuur K.', category: 'education', location: 'Makurdi', at: ago(5), content: 'Looking for a quiet place to study for exams. Libraries, cafes, anything with reliable power. Suggestions?' },
  { id: 's4', author: 'Emmanuel T.', category: 'technology', location: 'Makurdi', at: ago(8), content: 'Starting a weekly meetup for beginners learning web development. Free to join; we will share the venue soon.', media: { tone: 'mint', label: 'Weekly web dev meetup' } },
  { id: 's5', author: 'Ngozi O.', category: 'business', location: 'Wurukum', at: ago(11), content: 'Tip for small food vendors: clear photos and a simple price list make a big difference when customers find you online.' },
  { id: 's6', author: 'Benue Sports Club (sample)', category: 'sports', location: 'Makurdi', at: ago(20), content: 'Friendly football match this Saturday afternoon. All skill levels welcome. Bring water.', media: { tone: 'coral', label: 'Saturday football' } },
  { id: 's7', author: 'Aondover S.', category: 'campus', location: 'North Bank', at: ago(26), content: 'Students: a reminder to confirm exam timetables with your department directly, not from forwarded messages.' },
  { id: 's8', author: 'Mimidoo L.', category: 'entertainment', location: 'Makurdi', at: ago(30), content: 'Which local artists should be on a Benue playlist? Drop your picks.' },
  { id: 's9', author: 'Platform notice (sample)', category: 'announcements', location: 'Benue', at: ago(40), content: 'Welcome to the Orvya preview. Content on this page is sample data used to test the layout.' },
  { id: 's13', author: 'Resident group (sample)', category: 'politics', topic: 'meetings', location: 'Makurdi', at: ago(14), content: 'A town hall on local road repairs is planned. Residents can send questions in advance. Please keep the discussion respectful and stick to the issues.' },
  { id: 's14', author: 'Adaobi N.', category: 'politics', topic: 'elections', location: 'Benue', at: ago(34), content: 'How do I check whether my voter registration is still active? I would like to use the official channel, not a forwarded message.' },
  { id: 's15', author: 'Civic forum (sample)', category: 'politics', topic: 'policy', location: 'Makurdi', at: ago(48), content: 'The council is asking for public comments on a draft waste-collection plan. Read the summary and share which service improvements matter most in your ward.' },
  { id: 's16', author: 'Samuel A.', category: 'politics', topic: 'elections', location: 'Guma', at: ago(62), content: 'What documents should a first-time candidate check before submitting nomination papers? Please point to the official public notice rather than a rumour.' },
  { id: 's17', author: 'Community radio (sample)', category: 'politics', topic: 'meetings', location: 'Benue', at: ago(80), content: 'A public forum on school funding will hold at the community hall this Saturday. Organisers say questions can be submitted at the entrance.' },
  { id: 's18', author: 'Grace O.', category: 'politics', topic: 'civic', location: 'Makurdi', at: ago(100), content: 'Can someone explain how the published budget line for street lighting is meant to be spent? I found the document but the breakdown is hard to follow.' },
  { id: 's10', author: 'Terhemba J.', category: 'opportunities', location: 'Makurdi', at: ago(52), content: 'Sharing a reminder: always verify any job or scholarship offer from the official source before paying or sending documents.' },
  { id: 's11', author: 'Hembadoon P.', category: 'general', location: 'Makurdi', at: ago(60), content: 'What is the best time of day to visit the market if you want to avoid the crowds?' },
  { id: 's12', author: 'Event team (sample)', category: 'events', location: 'Makurdi', at: ago(75), content: 'Community clean-up volunteers wanted this weekend. Gloves and bags will be provided.', media: { tone: 'amber', label: 'Community clean-up' } },
];
export const SIDEBAR = {
  trending: [{ title: 'Best places to study in Makurdi?', tag: 'education' }, { title: 'Weekly web development meetup', tag: 'technology' }, { title: 'Weekend football match', tag: 'sports' }],
  events: [{ title: 'Campus Tech Meetup', venue: 'Sample Hall, Makurdi', at: inDays(4), tag: 'Technology', tone: 'cyan' }, { title: 'Community Clean-up', venue: 'Wadata Market area', at: inDays(6), tag: 'Community', tone: 'lime' }, { title: 'Small Business Workshop', venue: 'Sample Centre, Makurdi', at: inDays(11), tag: 'Business', tone: 'amber' }],
  opportunities: [
    { title: 'Junior Web Developer', provider: 'Sample Tech Ltd', type: 'Job', arrangement: 'Hybrid', location: 'Makurdi', deadlineDays: 14, pastel: 'peach' },
    { title: 'Undergraduate Scholarship Call', provider: 'Sample Foundation', type: 'Scholarship', location: 'Benue State', deadlineDays: 30, pastel: 'mint' },
    { title: 'Digital Skills Training', provider: 'Sample Academy', type: 'Training', arrangement: 'Onsite', location: 'Makurdi', deadlineDays: 9, pastel: 'lavender' }],
  businesses: [
    { name: "Mama Ngozi's Kitchen", category: 'Food', location: 'Wurukum', tone: 'amber' }, { name: 'QuickFix Phone Repairs', category: 'Repairs', location: 'High Level', tone: 'cyan' },
    { name: 'Bright Prints', category: 'Printing & design', location: 'Wadata', tone: 'pink' }, { name: 'Green Basket Market', category: 'Retail', location: 'North Bank', tone: 'lime' }],
  campus: [
    { title: 'Orientation week schedule', org: 'Sample Students’ Union', tag: 'Orientation', tone: 'lime', inDays: 3 },
    { title: 'Inter-faculty sports trials', org: 'Sample Sports Unit', tag: 'Sports', tone: 'coral', inDays: 5 },
    { title: 'Entrepreneurship society meeting', org: 'Sample Society', tag: 'Society', tone: 'cyan', inDays: 8 }],
  innovation: [{ title: 'Soil-moisture sensor for small farms', sector: 'Agritech', stage: 'Prototype' }, { title: 'Market price alert app', sector: 'Software', stage: 'Concept' }],
  sponsored: { sponsor: 'Sample Sponsor', headline: 'Your business could be featured here', body: 'Sponsored placements will always be clearly labelled.' },
};

export function filterPosts(posts, { q = '', category = 'all' } = {}) {
  const needle = q.trim().toLowerCase();
  const label = (id) => CATEGORIES.find((c) => c.id === id)?.label ?? '';
  return posts.filter((p) => (category === 'all' || p.category === category) &&
    (!needle || `${p.content} ${p.author} ${label(p.category)} ${p.location}`.toLowerCase().includes(needle)));
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function simulate() {
  const mode = new URLSearchParams(globalThis.location?.search || '').get('state');
  await delay(350);
  if (mode === 'error') throw new Error('Simulated failure');
  if (mode === 'loading') await new Promise(() => {});
  return mode;
}
// Same shape a real data-access function will have later: (params) -> { items, total, hasMore }
export async function fetchPosts({ q = '', category = 'all', page = 1, pageSize = 6 } = {}) {
  const mode = await simulate();
  const all = mode === 'empty' ? [] : filterPosts(POSTS, { q, category });
  const start = (page - 1) * pageSize;
  return { items: all.slice(start, start + pageSize), total: all.length, hasMore: start + pageSize < all.length };
}
export async function fetchSidebar() {
  const mode = await simulate();
  if (mode !== 'empty') return SIDEBAR;
  return { trending: [], events: [], opportunities: [], businesses: [], campus: [], innovation: [], sponsored: SIDEBAR.sponsored };
}
