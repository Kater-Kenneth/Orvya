import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
export const root = process.env.ORVYA_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
export async function startSite() {
  const server = http.createServer((req, res) => {
    const path = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+$/, 'index.html'));
    if (!path.startsWith(root) || !existsSync(path) || !extname(path)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' }); res.end(readFileSync(path));
  }).listen(0);
  return { server, base: `http://localhost:${server.address().port}` };
}
export const launch = async () => puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: 'shell' });
