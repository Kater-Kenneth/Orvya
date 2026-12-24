// SAMPLE DATA ONLY for the Politics section. Isolated so it can be removed when
// the real feed is connected in Milestone 5. There are NO engagement counts,
// funding figures, real party names or real politicians here.
import { POSTS } from './sample-data.js';

// Enrich the existing neutral Politics samples with topics. Keeping the
// enrichment here means sample-data.js remains the single source of posts.
for (const post of POSTS) {
  if (post.category !== 'politics' || post.topic) continue;
  post.topic = /voter|registration|nomination|official channel/i.test(post.content)
    ? 'elections'
    : /town hall|public forum|meeting|questions in advance/i.test(post.content)
      ? 'meetings'
      : /draft|budget|plan|service improvements/i.test(post.content)
        ? 'policy'
        : 'civic';
}

export const POLITICS_TOPICS = [
  { id: 'elections', label: 'Elections & voting' },
  { id: 'policy', label: 'Policy & services' },
  { id: 'meetings', label: 'Public meetings' },
  { id: 'civic', label: 'Civic questions' },
];

const topicMap = new Map(POLITICS_TOPICS.map((topic) => [topic.id, topic]));
export const topicLabel = (id) => topicMap.get(id)?.label ?? 'Civic questions';

/** Filter sample Politics posts by free text and topic. Pure: no DOM. */
export function filterPoliticsPosts(posts = POSTS, { q = '', topic = 'all' } = {}) {
  const needle = String(q ?? '').trim().toLowerCase();
  return posts.filter((post) => post.category === 'politics' && post.topic &&
    (topic === 'all' || post.topic === topic) &&
    (!needle || `${post.content} ${post.author} ${post.location} ${topicLabel(post.topic)}`
      .toLowerCase().includes(needle)));
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function simulate() {
  const mode = new URLSearchParams(globalThis.location?.search || '').get('state');
  await delay(350);
  if (mode === 'error') throw new Error('Simulated failure');
  if (mode === 'loading') await new Promise(() => {});
  return mode;
}

/** Same shape as a real data-access call: (params) -> { items, total, hasMore }. */
export async function fetchPoliticsPosts({ q = '', topic = 'all', page = 1, pageSize = 4 } = {}) {
  const mode = await simulate();
  const all = mode === 'empty' ? [] : filterPoliticsPosts(POSTS, { q, topic });
  const start = (page - 1) * pageSize;
  return {
    items: all.slice(start, start + pageSize),
    total: all.length,
    hasMore: start + pageSize < all.length,
  };
}
