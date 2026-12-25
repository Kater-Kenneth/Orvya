import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME, MODULES, AUTH, FOOTER_LINKS, BOTTOM_NAV } from '../js/nav-config.js';
import { POSTS, SIDEBAR, filterPosts, fetchPosts } from '../js/sample/sample-data.js';
import { CATEGORIES, categoryLabel, categoryTone, classifyPostCategory } from '../js/taxonomy.js';
import { BRAND } from '../js/brand.js';
import { timeAgo } from '../js/format.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const htmlFiles = readdirSync(root).filter((f) => f.endsWith('.html'));
const local = (u) => u && !/^(https?:|mailto:|tel:|#|data:)/.test(u);
const strip = (u) => u.split('#')[0].split('?')[0];

test('every navigation destination exists as a file', () => {
  const hrefs = [HOME.href, ...MODULES.map((m) => m.href), ...Object.values(AUTH), ...FOOTER_LINKS.map((l) => l.href), ...BOTTOM_NAV.map((m) => m.href)];
  for (const h of hrefs) {
    const page = join(root, strip(h));
    assert.ok(existsSync(page), `missing page: ${h}`);
    const fragment = h.split('#')[1];
    if (fragment) assert.match(readFileSync(page, 'utf8'), new RegExp(`id=["']${fragment}["']`), `missing anchor: ${h}`);
  }
});
test('all local href/src/stylesheet/script references in HTML files resolve', () => {
  for (const f of htmlFiles) {
    const src = readFileSync(join(root, f), 'utf8');
    for (const m of src.matchAll(/(?:href|src)="([^"]+)"/g)) if (local(m[1])) assert.ok(existsSync(join(root, strip(m[1]))), `${f} -> ${m[1]} not found`);
  }
});
test('JS import specifiers resolve', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.js') ? [join(d, e.name)] : []);
  for (const f of walk(join(root, 'js'))) for (const m of readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'/g)) assert.ok(existsSync(join(dirname(f), m[1])), `${f} imports missing ${m[1]}`);
});
test('every page has title, description, one h1, and main#main (shell-less preview excepted for nothing)', () => {
  for (const f of htmlFiles) {
    const s = readFileSync(join(root, f), 'utf8');
    assert.match(s, /<title>[^<]+<\/title>/, `${f} title`); assert.match(s, /<meta name="description" content="[^"]+"/, `${f} description`);
    assert.equal((s.match(/<h1[\s>]/g) || []).length, 1, `${f} must have exactly one h1`); assert.match(s, /<main id="main"/, `${f} main`);
  }
});
test('sample data: all posts have valid categories and NO engagement counts', () => {
  const banned = /^(likes?|comments?|views?|shares?|reactions?|followers?|count|replies)/i;
  for (const p of POSTS) { assert.ok(CATEGORIES.some((c) => c.id === p.category), p.id); for (const k of Object.keys(p)) assert.doesNotMatch(k, banned, `${p.id}.${k}`); }
  for (const list of Object.values(SIDEBAR)) for (const it of [].concat(list)) for (const k of Object.keys(it)) assert.doesNotMatch(k, banned);
  assert.ok(POSTS.some((p) => p.sponsored), 'a sponsored sample exists to test labelling');
});
test('filterPosts: category, text (case-insensitive), combined, no match', () => {
  assert.equal(filterPosts(POSTS, {}).length, POSTS.length);
  assert.ok(filterPosts(POSTS, { category: 'sports' }).every((p) => p.category === 'sports') && filterPosts(POSTS, { category: 'sports' }).length > 0);
  assert.ok(filterPosts(POSTS, { q: 'STUDY' }).length >= 1);
  assert.equal(filterPosts(POSTS, { q: 'study', category: 'sports' }).length, 0);
  assert.equal(filterPosts(POSTS, { q: 'zzzzzz' }).length, 0);
});
test('fetchPosts paginates without overlap and flags hasMore', async () => {
  const seen = []; let page = 1; let result;
  do {
    result = await fetchPosts({ page, pageSize: 5 });
    if (page === 1) assert.equal(result.items.length, 5);
    seen.push(...result.items);
    if (result.hasMore) assert.equal(result.items.length, 5);
    page += 1;
  } while (result.hasMore && page < 50);
  assert.equal(result.hasMore, false);
  assert.equal(new Set(seen.map((p) => p.id)).size, POSTS.length);
});
test('timeAgo', () => {
  const now = new Date('2026-01-10T12:00:00Z');
  assert.equal(timeAgo('2026-01-10T11:59:40Z', now), 'just now'); assert.match(timeAgo('2026-01-10T10:00:00Z', now), /2 hours ago/); assert.match(timeAgo('2026-01-08T12:00:00Z', now), /2 days ago/);
});

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
test('rebrand: the old name appears nowhere in pages, scripts, styles or docs; every page title says Orvya', () => {
  for (const f of walk(root).filter((f) => /\.(html|js|css|md|json)$/.test(f) && !f.includes('migrations'))) {
    const t = readFileSync(f, 'utf8');
    assert.ok(!/Benue Connect|benue-connect|bc-theme/.test(t), `old brand left in ${f}`);
  }
  for (const f of htmlFiles) if (f !== 'style-preview.html') assert.match(readFileSync(join(root, f), 'utf8'), /<title>[^<]*Orvya/, f);
  assert.equal(BRAND.name, 'Orvya'); assert.equal(BRAND.poweredBy, 'Tidef iTech');
});
test('logo and favicon assets exist and are valid SVG; the original upload is kept', () => {
  for (const f of ['orvya-mark.svg', 'favicon.svg']) assert.match(readFileSync(join(root, 'assets/images', f), 'utf8'), /^<svg[^>]+viewBox="0 0 331 331"/);
  assert.ok(existsSync(join(root, 'assets/images/orvya-logo-original.png')));
  for (const f of htmlFiles) assert.match(readFileSync(join(root, f), 'utf8'), /rel="icon"/, `${f} favicon`);
});
test('UI post categories are exactly the categories the database allows (cannot drift apart)', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/20261027000009_politics_and_review_switch.sql'), 'utf8');
  const list = sql.match(/add constraint posts_category_check check \(category in\s*\(([^)]+)\)\)/)[1].match(/'([a-z_]+)'/g).map((x) => x.replaceAll("'", ''));
  assert.deepEqual(CATEGORIES.map((c) => c.id).sort(), [...list].sort());
  const settings = sql.match(/insert into public\.category_settings[^;]+;/)[0].match(/\('([a-z_]+)'/g).map((x) => x.slice(2, -1));
  assert.deepEqual([...settings].sort(), [...list].sort(), 'every category has a review setting');
  assert.equal(categoryLabel('community_news'), 'Community news'); assert.equal(categoryLabel('politics'), 'Politics'); assert.equal(categoryLabel('nonsense'), 'General discussion'); assert.equal(categoryTone('sports'), 'coral');
});
test('Politics is wired through: category, tone, neutral sample posts, no real parties or politicians named', () => {
  assert.ok(CATEGORIES.some((c) => c.id === 'politics' && c.tone === 'sky'));
  const pol = POSTS.filter((p) => p.category === 'politics'); assert.ok(pol.length >= 2);
  const text = pol.map((p) => p.content + p.author).join(' ');
  assert.ok(!/\b(APC|PDP|LP|NNPP|Tinubu|Atiku|Obi|Buhari|Ortom|Alia)\b/.test(text), 'sample political content must not name real parties or people');
});
test('creator profiles use follows and the community feed uses ranked pagination', () => {
  const profiles = readFileSync(join(root, 'js/data-access/profiles.js'), 'utf8');
  const profilePage = readFileSync(join(root, 'js/profile-page.js'), 'utf8');
  const communityData = readFileSync(join(root, 'js/data-access/community.js'), 'utf8');
  const migration = readFileSync(join(root, 'supabase/migrations/20261030000011_ranked_community_feed.sql'), 'utf8');
  assert.match(profiles, /fetchFollowStats/);
  assert.match(profiles, /followCreator/);
  assert.match(profiles, /unfollowCreator/);
  assert.match(profilePage, /followers/);
  assert.match(communityData, /community_feed_page/);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /reaction_count/);
  assert.match(migration, /followed_creator/);
  assert.equal(classifyPostCategory('A football match'), 'sports');
});
test('cached follows, post-header toggles, cursor tabs and request-only chats are wired', () => {
  const profiles = readFileSync(join(root, 'js/data-access/profiles.js'), 'utf8');
  const communityData = readFileSync(join(root, 'js/data-access/community.js'), 'utf8');
  const communityPage = readFileSync(join(root, 'js/community-page.js'), 'utf8');
  const communityHtml = readFileSync(join(root, 'community.html'), 'utf8');
  const messaging = readFileSync(join(root, 'js/data-access/messaging.js'), 'utf8');
  const chats = readFileSync(join(root, 'js/chats-page.js'), 'utf8');
  const migration = readFileSync(join(root, 'supabase/migrations/20261225000013_follow_counts_cursor_feed_message_requests.sql'), 'utf8');
  assert.match(profiles, /followers_count, following_count/);
  assert.doesNotMatch(profiles, /count:\s*'exact'/);
  assert.match(communityData, /community_feed_cursor_page/);
  assert.match(communityData, /p_cursor_rank/);
  assert.match(communityPage, /followToggle/);
  assert.match(communityHtml, /For You \/ Local|community-feed-tabs/);
  assert.match(migration, /follows_update_cached_counts/);
  assert.match(migration, /public\.admin_set_profile_verification/);
  assert.match(migration, /private\.can_access_chat_media/);
  assert.match(chats, /Message requests/);
  assert.match(messaging, /subscribeToConversation/);
  assert.match(messaging, /conversation_id=eq\.\$\{conversationId\}/);
});
test('opportunities directory wires automatic screening, consent, appeals and existing listing flows', () => {
  const html = readFileSync(join(root, 'opportunities.html'), 'utf8');
  const page = readFileSync(join(root, 'js/opportunities-page.js'), 'utf8');
  const data = readFileSync(join(root, 'js/data-access/opportunities.js'), 'utf8');
  const utils = readFileSync(join(root, 'js/opportunities-utils.js'), 'utf8');
  const migration = readFileSync(join(root, 'supabase/migrations/20261225000014_opportunities_talent.sql'), 'utf8');
  const aiMigration = readFileSync(join(root, 'supabase/migrations/20261225000015_ai_opportunity_review.sql'), 'utf8');
  assert.match(html, /opportunities-page\.js/);
  assert.match(html, /Browse opportunities/);
  assert.match(html, /opportunity-filters/);
  assert.match(page, /Submit for review/);
  assert.match(page, /toggleOpportunitySave/);
  assert.match(page, /Awaiting review/);
  assert.match(page, /sent to OpenAI for automated screening/);
  assert.match(page, /requestHumanOpportunityReview/);
  assert.match(data, /opportunity_feed_page/);
  assert.match(data, /functions\.invoke\('review-opportunity'/);
  assert.match(data, /item_type', 'opportunity'/);
  assert.match(utils, /validateOpportunity/);
  assert.match(migration, /deadline > now\(\)/);
  assert.match(migration, /security invoker/i);
  assert.match(aiMigration, /request_human_opportunity_review/);
  assert.match(aiMigration, /service_role/);
});
test('utility navigation includes chats, follower lists and a central post action', () => {
  const nav = readFileSync(join(root, 'js/navigation.js'), 'utf8');
  const chats = readFileSync(join(root, 'chats.html'), 'utf8');
  const followers = readFileSync(join(root, 'followers.html'), 'utf8');
  assert.deepEqual(BOTTOM_NAV.map((item) => item.id), ['chats', 'post', 'followers']);
  assert.match(nav, /site-header--scrolling/);
  assert.match(nav, /feed-page/);
  assert.match(chats, /js\/chats-page\.js/);
  assert.match(followers, /js\/followers-page\.js/);
});
test('every tone used in data and nav has a CSS definition', () => {
  const css = readdirSync(join(root, 'css')).map((f) => readFileSync(join(root, 'css', f), 'utf8')).join('\n');
  const tones = new Set([...CATEGORIES.map((c) => c.tone), ...MODULES.map((m) => m.tone), ...SIDEBAR.events.map((e) => e.tone), ...SIDEBAR.campus.map((c) => c.tone), ...SIDEBAR.businesses.map((b) => b.tone), ...POSTS.filter((p) => p.media).map((p) => p.media.tone)]);
  for (const t of tones) assert.ok(css.includes(`.tone-${t}`), `missing .tone-${t}`);
  for (const o of SIDEBAR.opportunities) assert.ok(css.includes(`.pastel-${o.pastel}`), `missing .pastel-${o.pastel}`);
  for (const m of MODULES) assert.ok(css.includes(`.tone-${m.id}`), `missing module tone .tone-${m.id}`);
});
test('the [hidden] attribute cannot be defeated by component styles', () => {
  assert.match(readFileSync(join(root, 'css/base.css'), 'utf8'), /\[hidden\] \{ display: none !important; \}/);
});
