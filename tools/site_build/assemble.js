#!/usr/bin/env node
/**
 * assemble.js - Steps 3-9 of the static site build.
 *
 *  3. copy each entry's images alongside its HTML page
 *  4. site/index.html            - newest articles + year links
 *  5. site/year-<Y>.html         - all articles of a year (CS+EN chronological)
 *  6. site/lang-cs.html / lang-en.html - split by categories
 *  7. site/tag-<tag>.html        - one page per tag
 *  8. sitemap.xml + feed.xml
 *  9. shared layout + style.css
 *
 * Output goes to site/. No commit, no push.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { BASE, loadAll } = require('./build');
const { SITE, esc, czechDate, renderArticle } = require('./render');

const SITE_URL = 'https://czechspace.cz';

/** Human label for a tag slug like `programy-organizace-esa`. */
function tagLabel(tag) {
  return tag;
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }

function writeFile(rel, content) {
  const full = path.join(SITE, rel);
  ensureDir(path.dirname(full));
  fs.writeFileSync(full, content);
}

/** Article URL relative to site root, e.g. 2005/2005-12-28.start-giove.html */
function articleRel(page) {
  return renderArticle(page).rel.split(path.sep).join('/');
}

/** Shared page chrome for root-level listing pages. */
function page({ title, description, bodyHtml, root = '' }) {
  return `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">` : ''}
<link rel="stylesheet" href="${root}style.css">
</head>
<body>
<header class="site-header">
  <a class="brand" href="${root}index.html">Blog Czech Space Office</a>
  <nav class="site-nav">
    <a href="${root}index.html">Home</a>
    <a href="${root}lang-cs.html">Česky</a>
    <a href="${root}lang-en.html">English</a>
  </nav>
</header>
<main>
${bodyHtml}
</main>
<footer class="site-footer">
  <p>Czech Space Office — archiv blogu</p>
</footer>
</body>
</html>
`;
}

/** One <li> for an article in a listing. */
function item(page) {
  const url = articleRel(page);
  const lang = page.lang === 'en' ? ' <span class="lang">EN</span>' : '';
  return `<li><a href="${url}">${esc(page.meta.title || page.name)}</a>${lang}` +
    `<time datetime="${esc(page.meta.date)}">${esc(czechDate(page.meta.date))}</time>` +
    (page.meta.description ? `<p class="desc">${esc(page.meta.description)}</p>` : '') +
    `</li>`;
}

function list(items) {
  return `<ul class="post-list">\n${items.join('\n')}\n</ul>`;
}

function main() {
  const all = loadAll().filter((p) => p.meta.date); // skip undated
  const byNewest = [...all].sort((a, b) => (b.meta.date + b.name).localeCompare(a.meta.date + a.name));
  const years = [...new Set(all.map((p) => p.year))].sort();

  // ---- Step 3 + 2: write article HTML and copy images ----
  let articleCount = 0, imageCount = 0;
  for (const p of all) {
    const { rel, html } = renderArticle(p);
    writeFile(rel, html);
    articleCount++;
    const outDir = path.join(SITE, path.dirname(rel));
    ensureDir(outDir);
    for (const f of fs.readdirSync(p.dir)) {
      if (/\.(jpe?g|png|gif)$/i.test(f)) {
        fs.copyFileSync(path.join(p.dir, f), path.join(outDir, f));
        imageCount++;
      }
    }
  }

  // ---- Step 4: index.html ----
  const yearLinks = years.map((y) =>
    `<a class="year-link" href="year-${y}.html">${y}</a>`).join('\n');
  writeFile('index.html', page({
    title: 'Blog Czech Space Office',
    description: 'Archiv blogu České kosmické kanceláře (Czech Space Office).',
    bodyHtml: `<h1>Blog Czech Space Office</h1>
<p class="intro">Archiv článků ${years[0]}–${years[years.length - 1]} (${all.length} článků).</p>
<nav class="years">${yearLinks}</nav>
<h2>Nejnovější články</h2>
${list(byNewest.slice(0, 20).map(item))}`,
  }));

  // ---- Step 5: year-<Y>.html ----
  for (const y of years) {
    const inYear = all.filter((p) => p.year === y)
      .sort((a, b) => (a.meta.date + a.name).localeCompare(b.meta.date + b.name));
    const idx = years.indexOf(y);
    const prev = idx > 0 ? `<a href="year-${years[idx - 1]}.html">← ${years[idx - 1]}</a>` : '';
    const next = idx < years.length - 1 ? `<a href="year-${years[idx + 1]}.html">${years[idx + 1]} →</a>` : '';
    writeFile(`year-${y}.html`, page({
      title: `Rok ${y} — Blog Czech Space Office`,
      bodyHtml: `<h1>Rok ${y}</h1>
<nav class="year-nav">${prev} <a href="index.html">Home</a> ${next}</nav>
${list(inYear.map(item))}`,
    }));
  }

  // ---- Step 6: lang-cs.html / lang-en.html ----
  for (const lang of ['cs', 'en']) {
    const items = byNewest.filter((p) => p.lang === lang);
    const label = lang === 'cs' ? 'Česky' : 'English';
    writeFile(`lang-${lang}.html`, page({
      title: `${label} — Blog Czech Space Office`,
      bodyHtml: `<h1>${label}</h1>
<p class="intro">${items.length} článků.</p>
${list(items.map(item))}`,
    }));
  }

  // ---- Step 7: tag-<tag>.html ----
  const tagMap = {};
  for (const p of all) for (const t of p.meta.tags) (tagMap[t] = tagMap[t] || []).push(p);
  const tags = Object.keys(tagMap).sort();
  for (const t of tags) {
    const items = tagMap[t].sort((a, b) => (b.meta.date + b.name).localeCompare(a.meta.date + a.name));
    writeFile(`tag-${t}.html`, page({
      title: `${tagLabel(t)} — Blog Czech Space Office`,
      bodyHtml: `<h1>${esc(tagLabel(t))}</h1>
<p class="intro">${items.length} článků s tímto tagem.</p>
${list(items.map(item))}`,
    }));
  }

  // ---- Step 8: sitemap.xml + feed.xml ----
  const urls = ['', 'index.html', 'lang-cs.html', 'lang-en.html']
    .concat(years.map((y) => `year-${y}.html`))
    .concat(tags.map((t) => `tag-${t}.html`))
    .concat(all.map(articleRel));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE_URL}/${u}</loc></url>`).join('\n')}
</urlset>
`;
  writeFile('sitemap.xml', sitemap);

  const feedItems = byNewest.slice(0, 30).map((p) => {
    const url = `${SITE_URL}/${articleRel(p)}`;
    return `  <item>
    <title>${esc(p.meta.title || p.name)}</title>
    <link>${url}</link>
    <guid>${url}</guid>
    <pubDate>${new Date(p.meta.date + 'T00:00:00Z').toUTCString()}</pubDate>
    <description>${esc(p.meta.description || '')}</description>
  </item>`;
  }).join('\n');
  writeFile('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>Blog Czech Space Office</title>
  <link>${SITE_URL}/</link>
  <description>Archiv blogu České kosmické kanceláře</description>
${feedItems}
</channel>
</rss>
`);

  // ---- Step 9: style.css ----
  writeFile('style.css', `:root { --fg:#1a1a1a; --muted:#666; --accent:#0b5fa5; --bg:#fff; --line:#e5e5e5; }
* { box-sizing: border-box; }
body { margin:0; font:16px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif; color:var(--fg); background:var(--bg); }
.site-header { display:flex; justify-content:space-between; align-items:center; padding:1rem 1.5rem; border-bottom:1px solid var(--line); flex-wrap:wrap; gap:.5rem; }
.brand { font-weight:700; text-decoration:none; color:var(--fg); }
.site-nav a { margin-left:1rem; text-decoration:none; color:var(--accent); }
main { max-width:760px; margin:0 auto; padding:1.5rem; }
h1 { line-height:1.25; }
.byline { color:var(--muted); margin:.25rem 0; }
.author { color:var(--muted); margin:.25rem 0 1.5rem; }
article.post img { max-width:100%; height:auto; }
figure { margin:1.5rem 0; }
figcaption { color:var(--muted); font-size:.9rem; margin-top:.35rem; }
.post-list { list-style:none; padding:0; }
.post-list li { padding:.75rem 0; border-bottom:1px solid var(--line); }
.post-list a { text-decoration:none; color:var(--accent); font-weight:600; }
.post-list time { display:block; color:var(--muted); font-size:.85rem; }
.post-list .desc { margin:.25rem 0 0; color:var(--muted); }
.lang { font-size:.7rem; background:#eee; padding:.05rem .35rem; border-radius:3px; vertical-align:middle; }
.years { display:flex; flex-wrap:wrap; gap:.5rem; margin:1rem 0 2rem; }
.year-link { padding:.25rem .6rem; border:1px solid var(--line); border-radius:4px; text-decoration:none; color:var(--accent); }
.year-nav { margin:.5rem 0 1.5rem; display:flex; gap:1rem; }
.site-footer { border-top:1px solid var(--line); padding:1.5rem; color:var(--muted); text-align:center; font-size:.9rem; }
.intro { color:var(--muted); }
`);

  console.log('articles:', articleCount, '| images:', imageCount);
  console.log('years:', years.length, '| tags:', tags.length);
  console.log('listing pages:', 1 + years.length + 2 + tags.length, '| sitemap urls:', urls.length);
  console.log('output:', SITE);
}

module.exports = { main, articleRel };

if (require.main === module) main();
