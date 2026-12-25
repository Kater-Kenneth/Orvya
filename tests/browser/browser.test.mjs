// Real-browser checks: console errors, layout overflow, navigation, native <dialog>, keyboard, states, theme.
// Starts its own tiny static server (no Python needed). Optional screenshots: SHOTS=1 npm test
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

const root = process.env.ORVYA_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
const pages = readdirSync(root).filter((f) => f.endsWith('.html'));
let server, base, browser;

before(async () => {
  server = http.createServer((req, res) => {
    const path = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+$/, 'index.html'));
    if (!path.startsWith(root) || !existsSync(path) || !extname(path)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' }); res.end(readFileSync(path));
  }).listen(0); base = `http://localhost:${server.address().port}`;
  browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: 'shell' });
});
after(async () => { await browser?.close(); server?.close(); });

async function open(page, { w = 1440, h = 900, theme = 'dark', query = '' } = {}) {
  const p = await browser.newPage(); await p.setViewport({ width: w, height: h });
  const problems = [];
  p.on('console', (m) => { if (m.type() === 'error') problems.push(`console.error: ${m.text()}`); });
  p.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`)); p.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()}`));
  p.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  // Same-origin reset (single-process Chromium cannot create separate contexts): clear storage, then seed the starting theme once.
  await p.goto(`${base}/assets/images/favicon.svg`); await p.evaluate((t) => { localStorage.clear(); localStorage.setItem('orvya-theme', t); }, theme);
  await p.goto(`${base}/${page}${query}`, { waitUntil: 'networkidle0' }); await new Promise((r) => setTimeout(r, 700));
  p.problems = problems; return p;
}
const $count = (p, sel) => p.$$eval(sel, (n) => n.length);
const visible = (p, sel) => p.$eval(sel, (n) => { const r = n.getBoundingClientRect(); const s = getComputedStyle(n); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).catch(() => false);

describe('every page loads cleanly at phone, tablet and desktop widths in both themes', () => {
  for (const page of pages) for (const w of [390, 820, 1440]) for (const theme of ['dark', 'light']) {
    it(`${page} @${w} ${theme}`, async () => {
      const p = await open(page, { w, theme }); mkdirSync('shots', { recursive: true });
      try {
        assert.deepEqual(p.problems, [], 'console errors / failed requests');
        const o = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        assert.ok(o.sw <= o.cw, `horizontal overflow: ${o.sw} > ${o.cw}`);
        assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), theme);
        if (page !== 'style-preview.html') {
          assert.equal(await $count(p, '.site-header'), 1, 'shell mounted once'); assert.equal(await $count(p, 'h1'), 1);
          const feedPage = ['index.html', 'community.html', 'politics.html'].includes(page);
          assert.equal(await visible(p, '.bottom-nav'), w <= 1023 && !feedPage, 'bottom nav is limited to small non-feed pages');
          assert.equal(await visible(p, '.header-quick-nav'), true, 'quick actions stay in the top bar');
        }
        if (process.env.SHOTS) await p.screenshot({ path: `shots/${page}-${w}-${theme}.png`, fullPage: true });
      } finally { await p.close(); }
    });
  }
});

describe('navigation', () => {
  it('every desktop nav, footer and bottom-nav link leads to a working page', async () => {
    const p = await open('index.html', { w: 1440 });
    const hrefs = await p.$$eval('.header-quick-nav a, .site-footer a, .bottom-nav a, .drawer a', (a) => [...new Set(a.map((x) => x.getAttribute('href')))]);
    assert.ok(hrefs.length >= 11);
    for (const h of hrefs) { const r = await fetch(`${base}/${h}`); assert.equal(r.status, 200, h); }
    await p.close();
  });
  it('the current page is marked in the nav (aria-current)', async () => {
    const p = await open('opportunities.html', { w: 1440 });
    assert.equal(await p.$eval('.drawer__nav [aria-current="page"]', (n) => n.textContent.trim()), 'Opportunities'); await p.close();
  });
  it('header search submits to search.html with the query, shown as plain text (no HTML injection)', async () => {
    const p = await open('index.html', { w: 1440 });
    await p.type('#search-desktop', '<img src=x onerror=alert(1)>'); await Promise.all([p.waitForNavigation(), p.keyboard.press('Enter')]);
    assert.match(p.url(), /search\.html\?q=/); assert.equal(await $count(p, '#search-summary img'), 0);
    assert.match(await p.$eval('#search-summary', (n) => n.textContent), /<img src=x/); await p.close();
  });
  it('logo mark renders as an SVG with the two orbit nodes', async () => {
    const p = await open('index.html'); assert.equal(await $count(p, '.brand__mark svg circle'), 3); assert.equal(await $count(p, '.brand__mark svg path'), 2); await p.close();
  });
});

describe('theme', () => {
  it('toggle switches theme with exactly one click, persists across reload, and changes real colours', async () => {
    const p = await open('index.html', { theme: 'dark' }); const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const dark = await bg(); await p.click('[data-theme-toggle]');
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'light'); assert.notEqual(await bg(), dark);
    await p.evaluate(() => localStorage.getItem('orvya-theme')).then((v) => assert.equal(v, 'light'));
    await p.reload({ waitUntil: 'networkidle0' }); assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'light'); await p.close();
  });
});

describe('homepage behaviour (real browser)', () => {
  it('feed loads 6 posts; Load more adds more until all 14 sample posts are shown, then the button hides', async () => {
    const p = await open('index.html'); assert.equal(await $count(p, '#feed-list article'), 6);
    await p.click('#feed-more'); await new Promise((r) => setTimeout(r, 700)); assert.equal(await $count(p, '#feed-list article'), 12); assert.equal(await visible(p, '#feed-more'), true);
    await p.click('#feed-more'); await new Promise((r) => setTimeout(r, 700)); assert.equal(await $count(p, '#feed-list article'), 14);
    assert.equal(await visible(p, '#feed-more'), false); await p.close();
  });
  it('category chips filter, and Clear filters restores the feed', async () => {
    const p = await open('index.html');
    await p.evaluate(() => [...document.querySelectorAll('.chip')].find((c) => c.textContent === 'Sports').click()); await new Promise((r) => setTimeout(r, 700));
    assert.equal(await $count(p, '#feed-list article'), 1);
    await p.type('#feed-search', 'zzzz'); await new Promise((r) => setTimeout(r, 900)); assert.match(await p.$eval('#feed-list', (n) => n.textContent), /No posts found/);
    await p.click('#feed-list .state button'); await new Promise((r) => setTimeout(r, 700)); assert.equal(await $count(p, '#feed-list article'), 6); await p.close();
  });
  it('Politics is a category: its chip shows only politics posts and a neutral review notice; other categories show no notice', async () => {
    const p = await open('index.html'); assert.equal(await visible(p, '#category-note'), false);
    await p.evaluate(() => [...document.querySelectorAll('.chip')].find((c) => c.textContent === 'Politics').click()); await new Promise((r) => setTimeout(r, 700));
    assert.equal(await visible(p, '#category-note'), true); const note = await p.$eval('#category-note', (n) => n.textContent);
    assert.match(note, /checked by moderators/); assert.match(note, /never which side/); assert.equal(await $count(p, '#category-note a[href="guidelines.html"]'), 1);
    assert.equal(await $count(p, '#feed-list article'), 2); assert.deepEqual(await p.$$eval('#feed-list .tag', (t) => [...new Set(t.map((x) => x.textContent))]), ['Politics']);
    await p.evaluate(() => [...document.querySelectorAll('.chip')].find((c) => c.textContent === 'Sports').click()); await new Promise((r) => setTimeout(r, 500)); assert.equal(await visible(p, '#category-note'), false); await p.close();
  });
  it('post text is rendered as text, never HTML (stored-XSS guard)', async () => {
    const p = await open('index.html');
    const bad = await p.evaluate(async () => { const { renderPostCard } = await import('./js/feed.js');
      const n = renderPostCard({ id: 'x', author: '<img src=x onerror=alert(1)>', category: 'general', location: '<b>L</b>', at: new Date().toISOString(), content: '<script>alert(1)</script>' });
      document.body.append(n); return n.querySelectorAll('script, img[onerror], b').length; });
    assert.equal(bad, 0); await p.close();
  });
  it('the composer opens a REAL modal dialog; Escape closes it and focus returns', async () => {
    const p = await open('index.html'); await p.focus('#composer'); await p.keyboard.press('Enter'); await new Promise((r) => setTimeout(r, 300));
    assert.equal(await p.$eval('dialog.modal', (d) => d.open), true); assert.match(await p.$eval('dialog.modal', (d) => d.textContent), /Share with your city/);
    assert.equal(await p.evaluate(() => document.activeElement.closest('dialog') !== null), true, 'focus moved inside the dialog');
    await p.keyboard.press('Escape'); await new Promise((r) => setTimeout(r, 200));
    assert.equal(await $count(p, 'dialog.modal'), 0); assert.equal(await p.evaluate(() => document.activeElement.id), 'composer', 'focus restored to the trigger'); await p.close();
  });
  it('reactions explain that sign-in is needed (no fake interaction); toast announces politely', async () => {
    const p = await open('index.html'); await p.click('[data-reaction="like"]'); await new Promise((r) => setTimeout(r, 200));
    assert.match(await p.$eval('.toast', (t) => t.textContent), /Sign in to like posts/); assert.equal(await p.$eval('.toast', (t) => t.getAttribute('role')), 'status'); await p.close();
  });
  it('content menu opens by keyboard, arrow keys move, Escape closes and returns focus', async () => {
    const p = await open('index.html'); await p.focus('[data-dropdown-toggle]'); await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('role')), 'menuitem');
    await p.keyboard.press('ArrowDown'); assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Share');
    await p.keyboard.press('Escape'); assert.equal(await p.evaluate(() => document.activeElement.hasAttribute('data-dropdown-toggle')), true); await p.close();
  });
  it('pastel opportunity cards use three different colours; sponsored items are labelled', async () => {
    const p = await open('index.html'); const cols = await p.$$eval('.pastel-card', (c) => c.map((x) => getComputedStyle(x).backgroundColor));
    assert.equal(new Set(cols).size, 3, cols.join(' | ')); assert.ok(await $count(p, '.sponsored-label') >= 2); await p.close();
  });
  it('?state=error shows an error with Retry; ?state=empty shows empty states', async () => {
    let p = await open('index.html', { query: '?state=error' }); assert.ok(await $count(p, '#feed-list [role="alert"] button') === 1); await p.close();
    p = await open('index.html', { query: '?state=empty' }); assert.match(await p.$eval('#feed-list', (n) => n.textContent), /No posts found/); await p.close();
  });
});

describe('mobile', () => {
  it('menu drawer opens as a real dialog listing Home + 6 modules; Escape closes', async () => {
    const p = await open('index.html', { w: 390, h: 844 }); await p.click('.site-header [aria-label="Open menu"]'); await new Promise((r) => setTimeout(r, 300));
    assert.equal(await p.$eval('dialog.drawer', (d) => d.open), true); assert.equal(await $count(p, 'dialog.drawer .drawer__nav a'), 7);
    await p.keyboard.press('Escape'); await new Promise((r) => setTimeout(r, 200)); assert.equal(await p.$eval('dialog.drawer', (d) => d.open), false); await p.close();
  });
  it('bottom nav: every item has an accessible name; touch targets are at least 44px', async () => {
    const p = await open('opportunities.html', { w: 390, h: 844 });
    const items = await p.$$eval('.bottom-nav__item', (n) => n.map((x) => ({ name: x.textContent.trim(), h: x.getBoundingClientRect().height, w: x.getBoundingClientRect().width })));
    assert.equal(items.length, 3); assert.equal(items[1].name, 'Post');
    assert.ok(await p.$eval('.bottom-nav__item--post', (n) => n.getAttribute('href').includes('#composer')));
    for (const i of items) { assert.ok(i.name.length > 1, 'accessible name'); assert.ok(i.h >= 44 && i.w >= 36, JSON.stringify(i)); } await p.close();
  });
  it('bottom navigation is hidden on feed pages', async () => {
    const p = await open('index.html', { w: 390, h: 844 });
    assert.equal(await visible(p, '.bottom-nav'), false);
    await p.close();
  });
  it('top bar hides while scrolling and returns after scrolling pauses', async () => {
    const p = await open('index.html', { w: 390, h: 844 });
    await p.evaluate(() => window.scrollTo(0, 500));
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(await p.$eval('.site-header', (n) => n.classList.contains('site-header--scrolling')));
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(await p.$eval('.site-header', (n) => n.classList.contains('site-header--scrolling')), false);
    await p.close();
  });
  it('mobile search opens and focuses the input', async () => {
    const p = await open('index.html', { w: 390, h: 844 }); await p.click('.site-header [aria-label="Search"]');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'search-mobile'); await p.close();
  });
  it('no interactive element on the phone layout is smaller than 36px (touch comfort)', async () => {
    const p = await open('index.html', { w: 390, h: 844 });
    const small = await p.$$eval('button, a.btn, .chip, input', (n) => n.filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.height < 36 || r.width < 36) && !x.closest('[hidden]'); }).map((x) => x.className || x.tagName));
    assert.deepEqual(small, []); await p.close();
  });
});
