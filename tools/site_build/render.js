#!/usr/bin/env node
/**
 * render.js - Step 2 of the static site build.
 *
 * Renders each parsed entry into a full HTML article page under site/<year>/.
 * Consumes the parser from build.js (step 1) and `marked` for Markdown -> HTML.
 *
 * Page layout (per article):
 *   <title> / <meta description> / <time datetime> from front matter
 *   header "Blog Czech Space Office" + nav
 *   <h1> title
 *   byline: Czech date (*Praha, …*) + Autor: <name> (omitted when empty)
 *   body prose (gallery shortcode + Odkazy/Links blocks + link-ref defs dropped)
 *   images: each in its own figure, caption from popisky[N] matched by _N
 *   footer
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { marked } = require('marked');
const { BASE, loadAll } = require('./build');

const SITE = path.join(BASE, 'site');

const MONTHS_CZ = {
  1: 'ledna', 2: 'února', 3: 'března', 4: 'dubna', 5: 'května', 6: 'června',
  7: 'července', 8: 'srpna', 9: 'září', 10: 'října', 11: 'listopadu', 12: 'prosince',
};
const IMG_EXT = ['.jpg', '.jpeg', '.png', '.gif'];

/** 2005-12-28 -> "28. prosince 2005" */
function czechDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || '');
  if (!m) return dateStr || '';
  return `${parseInt(m[3], 10)}. ${MONTHS_CZ[parseInt(m[2], 10)] || ''} ${m[1]}`;
}

/** Escape for HTML text/attribute contexts. */
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const DATE_LINE_RE = /^\s*(Praha|Prague|Brno)?\s*,?\s*\d{1,2}\.?\s+[A-Za-zÁ-ž0-9]+(?:\.?\s*,?\s*\d{4})?\s*[–\-—:]\s*/i;

/** Drop gallery shortcode, Odkazy/Links blocks, link-ref defs; strip leading dateline. */
function cleanBody(body) {
  const kept = [];
  for (const ln of body.split('\n')) {
    const s = ln.trim();
    if (s.toLowerCase() === '{{ galerie() }}') continue;
    if (/^\*\*(Odkazy|Links):?\*\*$/i.test(s)) continue;
    if (/^\[[^\]]+\]:\s*\S+/.test(s)) continue;
    if (/^\[[^\]]+\]$/.test(s)) continue;
    kept.push(ln);
  }
  let text = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return text.replace(DATE_LINE_RE, '').replace(/^\s+/, '');
}

function paragraphs(text) {
  return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

function imageIndex(fn) {
  const m = /^_(\d+)\./.exec(fn);
  return m ? parseInt(m[1], 10) : null;
}

function findImages(dir) {
  return fs.readdirSync(dir)
    .filter((f) => IMG_EXT.includes(path.extname(f).toLowerCase()))
    .sort((a, b) => {
      const ia = imageIndex(a), ib = imageIndex(b);
      return (ia == null ? 999 : ia) - (ib == null ? 999 : ib) || a.localeCompare(b);
    });
}

function captionFor(img, caps) {
  const i = imageIndex(img);
  return i != null && i >= 1 && i <= caps.length ? caps[i - 1] : '';
}

/** Build the article body HTML: prose paragraphs with images interleaved. */
function renderBody(page) {
  const paras = paragraphs(cleanBody(page.body));
  const images = findImages(page.dir);
  const caps = page.meta.popisky || [];
  const figure = (img) =>
    `<figure><img src="${esc(img)}" alt="${esc(captionFor(img, caps))}">` +
    (captionFor(img, caps) ? `<figcaption>${esc(captionFor(img, caps))}</figcaption>` : '') +
    `</figure>`;

  const nImg = images.length, nPar = paras.length;
  if (nPar === 0) return images.map(figure).join('\n');
  if (nImg === 0) return paras.map((p) => `<p>${marked.parseInline(p)}</p>`).join('\n');

  const start = Math.max(0, Math.floor(nPar / 2) - Math.floor(nImg / 2));
  const slots = [];
  let used = -1;
  for (let k = 0; k < nImg; k++) {
    let s = Math.max(start + k, used + 1);
    s = Math.min(s, nPar - 1);
    slots.push(s);
    used = s;
  }
  const at = {};
  images.forEach((img, k) => { (at[slots[k]] = at[slots[k]] || []).push(img); });

  const out = [];
  paras.forEach((p, i) => {
    out.push(`<p>${marked.parseInline(p)}</p>`);
    (at[i] || []).forEach((img) => out.push(figure(img)));
  });
  return out.join('\n');
}

/** Relative path from an article page (site/<year>/x.html) to the site root. */
const ROOT = '../';

function layout({ title, description, canonical, bodyHtml, yearNav }) {
  return `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">` : ''}
<link rel="stylesheet" href="${ROOT}style.css">
</head>
<body>
<header class="site-header">
  <a class="brand" href="${ROOT}index.html">Blog Czech Space Office</a>
  <nav class="site-nav">
    <a href="${ROOT}index.html">Home</a>
    <a href="${ROOT}lang-cs.html">Česky</a>
    <a href="${ROOT}lang-en.html">English</a>
  </nav>
</header>
<main>
${bodyHtml}
</main>
<footer class="site-footer">
  ${yearNav || ''}
  <p>Czech Space Office — archiv blogu</p>
</footer>
</body>
</html>
`;
}

/** Render one article page object -> { relPath, html }. */
function renderArticle(page) {
  // An entry and its `.en` sibling share date+slug; keep them distinct so the
  // English page does not overwrite the Czech one. `.en` -> slug + "-en".
  let slug = page.meta.slug || page.name.replace(/^\d{4}-\d{2}-\d{2}\./, '');
  const isEn = /\.en$/.test(slug) || page.lang === 'en';
  slug = slug.replace(/\.en$/, '');
  if (isEn && !/-en$/.test(slug)) slug += '-en';
  const rel = path.join(page.year || 'unknown', `${page.meta.date}.${slug}.html`);
  const byline = [];
  byline.push(`<p class="byline"><time datetime="${esc(page.meta.date)}">Praha, ${esc(czechDate(page.meta.date))}</time></p>`);
  if ((page.meta.author || '').trim()) byline.push(`<p class="author">Autor: ${esc(page.meta.author)}</p>`);

  const bodyHtml = `<article class="post">
<h1>${esc(page.meta.title || page.name)}</h1>
${byline.join('\n')}
${renderBody(page)}
</article>`;

  return {
    rel,
    html: layout({
      title: `${page.meta.title || page.name} — Blog Czech Space Office`,
      description: page.meta.description || '',
      bodyHtml,
    }),
  };
}

module.exports = { SITE, ROOT, esc, czechDate, cleanBody, paragraphs, findImages, captionFor, renderBody, layout, renderArticle };

// Step 2 self-check: render a few articles and report.
if (require.main === module) {
  const all = loadAll();
  const picks = [
    all.find((p) => p.name.startsWith('2005-12-28.start-giove')),
    all.find((p) => p.name.startsWith('2008-10-24.magion')),
    all.find((p) => p.lang === 'en'),
  ].filter(Boolean);
  for (const p of picks) {
    const { rel, html } = renderArticle(p);
    console.log('---', rel, '---');
    console.log(html.split('\n').slice(0, 22).join('\n'));
    console.log('  ... (' + html.length + ' bytes)');
  }
}
