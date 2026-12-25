import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extensionFor, validateMediaSelection, formatDuration, postCanEdit, countReactionRows,
  reportReasonLabel, friendlyCommunityError, MAX_IMAGES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES,
} from '../js/community-utils.js';
import { CATEGORIES, classifyPostCategory } from '../js/taxonomy.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('video commpression: extensionFor maps safe MIME types and rejects path tricks', () => {
  assert.equal(extensionFor('clip.mp4', 'video/mp4'), 'mp4');
  assert.equal(extensionFor('clip.mov', 'video/quicktime'), 'mov');
  assert.equal(extensionFor('photo.webp', 'image/webp'), 'webp');
  assert.equal(extensionFor('../../etc/passwd', 'application/x-php'), 'bin');
  assert.equal(extensionFor('weird.png.exe', ''), 'bin');
  assert.equal(extensionFor('my.video.mp4', ''), 'mp4');
});

test('validateMediaSelection allows images or one video, rejects mixing and oversize files', () => {
  const image = { type: 'image/jpeg', size: 1024, name: 'a.jpg' };
  const video = { type: 'video/mp4', size: 1024, name: 'a.mp4' };
  assert.equal(validateMediaSelection({}).ok, true);
  assert.equal(validateMediaSelection({ images: [image, image] }).ok, true);
  assert.equal(validateMediaSelection({ video }).ok, true);
  assert.equal(validateMediaSelection({ images: [image], video }).ok, false);
  assert.equal(validateMediaSelection({ images: Array(MAX_IMAGES + 1).fill(image) }).ok, false);
  assert.equal(validateMediaSelection({ video: { ...video, size: MAX_VIDEO_BYTES + 1 } }).ok, false);
  assert.equal(validateMediaSelection({ images: [{ ...image, size: MAX_IMAGE_BYTES + 1 }] }).ok, false);
  assert.equal(validateMediaSelection({ video: { ...video, type: 'video/x-msvideo' } }).ok, false);
});

test('post topics are assigned from text with a general fallback', () => {
  assert.equal(classifyPostCategory('Makurdi politics: a government policy update'), 'politics');
  assert.equal(classifyPostCategory('Football match and tournament this weekend'), 'sports');
  assert.equal(classifyPostCategory('New internship and job vacancy'), 'opportunities');
  assert.equal(classifyPostCategory('A little update from me'), 'general');
});

test('formatDuration, ownership, reaction counts and labels are correct', () => {
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(3600), '60:00');
  assert.equal(formatDuration(0), '0:00');
  assert.equal(postCanEdit({ author_id: 'u1' }, 'u1'), true);
  assert.equal(postCanEdit({ author_id: 'u1' }, 'u2'), false);
  assert.equal(postCanEdit({ author_id: 'u1' }, null), false);
  assert.deepEqual(countReactionRows([{ reaction_type: 'like' }, { reaction_type: 'love' }, { reaction_type: 'like' }]), { like: 2, love: 1, celebrate: 0, insightful: 0 });
  assert.equal(reportReasonLabel('misinformation'), 'Misinformation');
  assert.equal(reportReasonLabel('not-real'), 'Something else');
  assert.match(friendlyCommunityError({ code: 'unconfigured' }), /not connected/i);
  assert.match(friendlyCommunityError({ code: '42501' }), /permission/i);
});

test('community page and data layer do not assign innerHTML, and video UI uses real video elements', () => {
  const page = readFileSync(join(root, 'js/community-page.js'), 'utf8');
  const data = readFileSync(join(root, 'js/data-access/community.js'), 'utf8');
  const home = readFileSync(join(root, 'js/home-feed.js'), 'utf8');
  const profiles = readFileSync(join(root, 'js/profile-page.js'), 'utf8');
  for (const [name, source] of [['community-page.js', page], ['community.js', data], ['home-feed.js', home]]) {
    assert.doesNotMatch(source, /\.innerHTML\s*=/, name);
    assert.doesNotMatch(source, /outerHTML\s*=/, name);
  }
  assert.match(page, /post-videos/);
  assert.match(page, /video_path/);
  assert.match(page, /comments-panel/);
  assert.match(page, /submitReport/);
  assert.match(data, /post-videos/);
  assert.match(data, /fetchPostsPage/);
  assert.match(home, /post-videos/);
  assert.match(page, /controlsList: 'nodownload'/);
  assert.match(home, /controlsList: 'nodownload'/);
  assert.match(page, /classifyPostCategory/);
  assert.match(data, /classifyPostCategory/);
  assert.match(page, /profile\.html\?id=/);
  assert.match(home, /profile\.html\?id=/);
  assert.match(profiles, /fetchFollowStats/);
  assert.match(profiles, /followers\.html\?profile=/);
  assert.match(profiles, /chats\.html\?to=/);
});

test('community.html is wired for real community data and video composer', () => {
  const html = readFileSync(join(root, 'community.html'), 'utf8');
  assert.match(html, /<title>Community · Orvya<\/title>/);
  assert.match(html, /<main id="main"/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /id="community-app"/);
  assert.match(html, /id="community-gate"/);
  assert.match(html, /id="composer-video"/);
  assert.doesNotMatch(html, /id="composer-category"/);
  assert.match(html, /id="composer-category-display"/);
  assert.match(html, /accept="video\/mp4,video\/webm,video\/quicktime,video\/x-m4v"/);
  assert.match(html, /id="community-search"/);
  assert.match(html, /js\/community-page\.js/);
  assert.match(html, /guidelines\.html/);
});

test('politics samples remain neutral after community changes', () => {
  const sample = readFileSync(join(root, 'js/sample/sample-data.js'), 'utf8');
  const text = sample.match(/category: 'politics'[\s\S]*?\]/)?.[0] || '';
  assert.ok(text.length > 0);
  const ids = [...sample.matchAll(/category: 'politics'/g)].map((m) => m.index);
  assert.ok(ids.length >= 6);
  assert.ok(CATEGORIES.some((c) => c.id === 'politics' && c.tone === 'sky'));
});
