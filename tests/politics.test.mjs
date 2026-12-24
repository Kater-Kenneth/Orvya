import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POSTS } from '../js/sample/sample-data.js';
import { POLITICS_TOPICS, topicLabel, filterPoliticsPosts, fetchPoliticsPosts } from '../js/sample/politics-data.js';
import { MODULES, FOOTER_LINKS } from '../js/nav-config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const politicsPosts = POSTS.filter((post) => post.category === 'politics');

test('Politics sample data uses only defined topics and carries no fake engagement counts', () => {
  assert.ok(politicsPosts.length >= 4, 'need enough sample posts to test filters and paging');
  for (const post of politicsPosts) {
    assert.ok(post.topic, `${post.id} needs a topic`);
    assert.ok(POLITICS_TOPICS.some((topic) => topic.id === post.topic), `${post.id} has an unknown topic`);
    for (const key of Object.keys(post)) assert.doesNotMatch(key, /^(likes?|comments?|views?|shares?|reactions?|followers?|count|replies)/i);
  }
});

test('Politics sample content names no real parties or politicians', () => {
  const text = politicsPosts.map((post) => `${post.content} ${post.author}`).join(' ');
  assert.ok(!/\b(APC|PDP|LP|NNPP|Tinubu|Atiku|Obi|Buhari|Ortom|Alia)\b/.test(text));
});

test('filterPoliticsPosts filters by topic, text and combined query', () => {
  assert.equal(filterPoliticsPosts(POSTS, {}).length, politicsPosts.length);
  for (const topic of POLITICS_TOPICS) {
    const result = filterPoliticsPosts(POSTS, { topic: topic.id });
    assert.ok(result.length >= 1, `no posts for topic ${topic.id}`);
    assert.ok(result.every((post) => post.topic === topic.id));
  }
  assert.ok(filterPoliticsPosts(POSTS, { q: 'VOTER' }).length >= 1);
  assert.equal(filterPoliticsPosts(POSTS, { q: 'voter', topic: 'meetings' }).length, 0);
  assert.equal(filterPoliticsPosts(POSTS, { q: 'zzzzzz' }).length, 0);
  assert.equal(topicLabel('elections'), 'Elections & voting');
});

test('fetchPoliticsPosts paginates without overlap and flags hasMore', async () => {
  const first = await fetchPoliticsPosts({ page: 1, pageSize: 2 });
  const second = await fetchPoliticsPosts({ page: 2, pageSize: 2 });
  const third = await fetchPoliticsPosts({ page: 3, pageSize: 2 });
  assert.equal(first.items.length, 2);
  assert.equal(first.hasMore, true);
  assert.equal(third.hasMore, false);
  assert.equal(new Set([...first.items, ...second.items, ...third.items].map((post) => post.id)).size, politicsPosts.length);
});

test('Politics is reachable from module navigation, footer and homepage', () => {
  const module = MODULES.find((item) => item.id === 'politics');
  assert.ok(module, 'Politics must be a module');
  assert.equal(module.href, 'politics.html');
  assert.equal(module.tone, 'sky');
  assert.ok(FOOTER_LINKS.some((link) => link.href === 'politics.html'));
  const home = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(home, /href="politics\.html"/);
  const css = ['pages.css', 'components.css', 'variables.css'].map((file) => readFileSync(join(root, 'css', file), 'utf8')).join('\n');
  assert.match(css, /\.tone-politics\s*\{/);
});

test('politics.html is a policy-aware sample page with accessible structure', () => {
  const html = readFileSync(join(root, 'politics.html'), 'utf8');
  assert.match(html, /<title>Politics · Orvya<\/title>/);
  assert.match(html, /<main id="main"/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /sample content/i);
  assert.match(html, /Reviewed before it appears/i);
  assert.match(html, /guidelines\.html/);
  assert.match(html, /report\.html/);
  assert.match(html, /js\/politics\.js/);
});

test('politics.js renders through safe DOM helpers and does not use innerHTML', () => {
  const js = readFileSync(join(root, 'js/politics.js'), 'utf8');
  assert.doesNotMatch(js, /\.innerHTML\s*=/);
  assert.match(js, /renderPoliticsCard/);
  assert.match(js, /emptyState/);
  assert.match(js, /errorState/);
});
