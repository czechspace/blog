#!/usr/bin/env node
/**
 * build.js - static site builder for the Czech Space Office blog.
 *
 * Step 1: parse content/<entry>/index.md (Hugo TOML front matter + body).
 *
 * Front matter lives between two `+++` lines and looks like:
 *   date = 2005-12-28
 *   updated = 2018-11-04
 *   title = "Start Giove-A"
 *   description = "..."
 *   slug ="start-giove"
 *   [taxonomies]
 *   categories = ["cs"]
 *   tags = ["programy-organizace-galileo", ...]
 *   [extra]
 *   author = ""
 *   popisky = ["Družice Giove-A"]
 *   related = ["nasa"]
 *
 * We keep the metadata (it drives titles, dates, language, tags, related links)
 * instead of throwing it away.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = path.resolve(__dirname, '..', '..');
const CONTENT = path.join(BASE, 'content');

/** Extract a TOML string value: `key = "value"`. */
function tomlString(fm, key) {
  const re = new RegExp('^\\s*' + key + '\\s*=\\s*"([^"]*)"', 'm');
  const m = fm.match(re);
  return m ? m[1] : '';
}

/**
 * Extract a TOML scalar (quoted string OR bare value such as a date).
 * `date = 2005-12-28` is a bare TOML date, not a quoted string.
 */
function tomlScalar(fm, key) {
  const re = new RegExp('^\\s*' + key + '\\s*=\\s*(.+?)\\s*$', 'm');
  const m = fm.match(re);
  if (!m) return '';
  let v = m[1].trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  return v;
}

/** Extract a TOML array of strings: `key = ["a", "b"]`. */
function tomlArray(fm, key) {
  const re = new RegExp('^\\s*' + key + '\\s*=\\s*\\[([^\\]]*)\\]', 'm');
  const m = fm.match(re);
  if (!m) return [];
  return (m[1].match(/"([^"]*)"/g) || []).map((s) => s.slice(1, -1));
}

/**
 * Split a raw index.md into (meta, body).
 * meta: { date, updated, title, description, slug, categories, tags, author, popisky, related }
 */
function parseEntry(raw) {
  const meta = {
    date: '',
    updated: '',
    title: '',
    description: '',
    slug: '',
    categories: [],
    tags: [],
    author: '',
    popisky: [],
    related: [],
  };
  if (!raw.startsWith('+++')) return { meta, body: raw };

  const end = raw.indexOf('\n+++', 3);
  if (end === -1) return { meta, body: raw };

  const fm = raw.slice(3, end);
  const body = raw.slice(end + 4).replace(/^\n+/, '');

  meta.date = tomlScalar(fm, 'date');
  meta.updated = tomlScalar(fm, 'updated');
  meta.title = tomlString(fm, 'title');
  meta.description = tomlString(fm, 'description');
  meta.slug = tomlString(fm, 'slug');
  meta.categories = tomlArray(fm, 'categories');
  meta.tags = tomlArray(fm, 'tags');
  meta.author = tomlString(fm, 'author');
  meta.popisky = tomlArray(fm, 'popisky');
  meta.related = tomlArray(fm, 'related');

  return { meta, body };
}

/** Load one entry directory into a page object. */
function loadEntry(entryDir) {
  const name = path.basename(entryDir);
  const raw = fs.readFileSync(path.join(entryDir, 'index.md'), 'utf8');
  const { meta, body } = parseEntry(raw);
  const lang = meta.categories.includes('en') ? 'en' : 'cs';
  return {
    name,
    dir: entryDir,
    meta,
    body,
    lang,
    year: (meta.date || '').slice(0, 4),
  };
}

/** Load every content/<entry>/index.md. */
function loadAll() {
  return fs
    .readdirSync(CONTENT)
    .filter((d) => fs.existsSync(path.join(CONTENT, d, 'index.md')))
    .map((d) => loadEntry(path.join(CONTENT, d)))
    .sort((a, b) => (a.meta.date + a.name).localeCompare(b.meta.date + b.name));
}

module.exports = { BASE, CONTENT, parseEntry, loadEntry, loadAll };

// Step 1 self-check: dump a couple of parsed entries when run directly.
if (require.main === module) {
  const all = loadAll();
  console.log('entries parsed:', all.length);
  const sample = all.find((p) => p.name.startsWith('2008-10-24.magion'));
  const en = all.find((p) => p.lang === 'en');
  for (const p of [all[0], sample, en].filter(Boolean)) {
    console.log('---', p.name, '---');
    console.log('  date:', p.meta.date, '| year:', p.year, '| lang:', p.lang);
    console.log('  title:', p.meta.title);
    console.log('  author:', JSON.stringify(p.meta.author));
    console.log('  tags:', p.meta.tags.length, '| popisky:', p.meta.popisky.length, '| related:', p.meta.related.length);
    console.log('  body chars:', p.body.length);
  }
}
