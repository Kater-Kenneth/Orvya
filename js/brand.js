// Orvya brand constants and the logo mark (an inline SVG built with DOM methods; uses currentColor so it works in both themes).
export const BRAND = { name: 'Orvya', poweredBy: 'Tidef iTech', tagline: 'Discover Your City. Find Opportunities. Grow Your Business.' };

const NS = 'http://www.w3.org/2000/svg';
const ARC = 'M66.5 43.7A157 157 0 0 1 307.6 232.3';
const NODE = { cx: 296.3, cy: 252.4 };
function s(tag, attrs, parent) { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); parent?.append(n); return n; }

/** The Orvya orbit mark. Decorative by default (the wordmark next to it carries the name). */
export function logoMark() {
  const svg = s('svg', { viewBox: '0 0 331 331', 'aria-hidden': 'true', focusable: 'false' });
  const g = s('g', { fill: 'none', stroke: 'currentColor', 'stroke-width': '15.5' }, svg);
  s('circle', { cx: '165.5', cy: '165.5', r: '83', 'stroke-width': '16.5' }, g);
  s('path', { d: ARC }, g);
  s('path', { d: ARC, transform: 'rotate(180 165.5 165.5)' }, g);
  for (const t of ['', 'rotate(180 165.5 165.5)']) s('circle', { cx: NODE.cx, cy: NODE.cy, r: '18.2', 'stroke-width': '13.6', ...(t ? { transform: t } : {}) }, g);
  return svg;
}
