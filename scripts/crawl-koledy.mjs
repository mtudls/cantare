#!/usr/bin/env node
// Polite crawler & parser for https://koledy.eu/ (<=2 req/s, resumable raw cache in data/koledy-raw/)
// Zero external dependencies. Owner has koledy.eu site owner's permission.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';

dns.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'data', 'koledy-raw');
const SEED_DIR = path.join(ROOT, 'server', 'seed');
const SEED_FILE = path.join(SEED_DIR, 'koledy.json');

const BASE_URL = 'https://koledy.eu';
const USER_AGENT = 'Cantare-importer/1.0 (+https://cantare.mtudls.pl)';
const MIN_DELAY_MS = 530; // <= 1.89 req/s (strictly <= 2 req/s)
const PARSE_ONLY = process.argv.includes('--parse-only');

// The 5 hand-timed carols in public/js/carols.js (must stay untouched & not duplicated)
const HAND_TIMED_SLUGS = new Set([
  'cicha-noc',
  'wsrod-nocnej-ciszy',
  'bog-sie-rodzi',
  'przybiezeli-do-betlejem',
  'lulajze-jezuniu',
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lastFetchAt = 0;
async function politeFetch(url) {
  const now = Date.now();
  const wait = MIN_DELAY_MS - (now - lastFetchAt);
  if (wait > 0) await sleep(wait);
  lastFetchAt = Date.now();

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html; charset=utf-8' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt === 5) throw err;
      await sleep(1200 * attempt);
    }
  }
}

export function decodeEntities(str) {
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    hellip: '…',
    laquo: '«',
    raquo: '»',
    bdquo: '„',
    rdquo: '”',
    ldquo: '“',
    rsquo: '’',
    lsquo: '‘',
    oacute: 'ó',
    Oacute: 'Ó',
  };
  return String(str || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => (name in named ? named[name] : m));
}

export function slugifyPl(str) {
  const map = {
    ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
    Ą: 'a', Ć: 'c', Ę: 'e', Ł: 'l', Ń: 'n', Ó: 'o', Ś: 's', Ź: 'z', Ż: 'z',
  };
  return String(str || '')
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => map[ch] || ch)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Detect chord-only lines like "C G7 a F", "D H7 e G A7 D", "fis cis h E"
const CHORD_TOKEN_RE = /^(?:[A-Ha-h](?:is|es|s|#|b)?(?:m|maj|min|dim|aug|sus|add)?\d?(?:\/[A-Ha-h](?:is|es|s|#|b)?)?|[|/:.\-()x\d]+)$/;

export function isChordOnlyLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return false;
  const tokens = trimmed.split(/\s+/);
  // Must have at least one chord letter token, and ALL tokens must look like chords/separators.
  // Avoid false positives on single-word Polish exclamations like "A" or "E" unless multi-token or has chord suffix/quality.
  let chordCount = 0;
  for (const tok of tokens) {
    if (!CHORD_TOKEN_RE.test(tok)) return false;
    if (/^[A-Ha-h]/.test(tok)) chordCount += 1;
  }
  if (chordCount === 0) return false;
  if (tokens.length === 1) {
    // Single token: only treat as chord if it has chord qualifier (#, b, is, es, digit, m/maj/dim/sus)
    return /^(?:[A-Ha-h](?:is|es|#|b)|[A-Ha-h](?:m|maj|min|dim|aug|sus|add)?\d|[A-Ha-h](?:m|maj|min|dim|aug|sus))$/.test(tokens[0]);
  }
  return chordCount >= 2;
}

export function parseCarolHtml(html, fallbackTitle = '') {
  // Locate main carol card: <div class="fiszka koleda">
  const startIdx = html.indexOf('<div class="fiszka koleda">');
  if (startIdx < 0) return null;

  // Slice up to Google Tag Manager / footer closing block
  let block = html.slice(startIdx);
  const gtmIdx = block.indexOf('<!-- Google Tag Manager');
  if (gtmIdx > 0) block = block.slice(0, gtmIdx);
  const bodyEnd = block.search(/<\/body>/i);
  if (bodyEnd > 0) block = block.slice(0, bodyEnd);

  // Extract <h2> title (strip inner <a><img></a> icons)
  let title = fallbackTitle;
  const h2Match = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(block);
  if (h2Match) {
    const rawH2 = h2Match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (rawH2) title = decodeEntities(rawH2);
    block = block.slice(h2Match.index + h2Match[0].length);
  }

  // Strip non-lyric blocks: videos, iframes, audio, scripts, styles, accords spans
  block = block
    .replace(/<div\s+class=['"]video['"][\s\S]*?<\/div>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<audio[\s\S]*?<\/audio>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<span\s+class=['"]accords['"][^>]*>[\s\S]*?<\/span>/gi, '');

  // Collapse raw HTML source newlines (koledy.eu uses <br> and .row divs for line breaks)
  block = block.replace(/[\r\n]+/g, ' ');

  // Convert structural line/paragraph breaks:
  // Each <div class='row'><div class='column'>LINE</div></div> becomes a single line (\nLINE\n?);
  // </div><br> after the last row becomes \n\n (verse boundary), while adjacent rows stay in one verse.
  block = block
    .replace(/<div\s+class=['"]row['"][^>]*>\s*<div\s+class=['"]column['"][^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi, '$1\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeEntities(block);

  // Split into verses on 2+ consecutive newlines
  const rawChunks = decoded.split(/\n[ \t]*\n+/);
  const verses = [];
  let refrain = null;

  for (const chunk of rawChunks) {
    const lines = chunk
      .split('\n')
      .map((l) =>
        l
          .replace(/\\(["'])/g, '$1') // unescape PHP-escaped quotes (\" -> ")
          .replace(/[ \t]+/g, ' ')
          .trim()
          .replace(/^>+\s*/, '') // strip stray leading > from malformed <br>> tags
          .replace(/^\d+[.)]\s*/, '') // strip leading verse numbers ("1. ", "2.", "3) ")
          .trim()
      )
      .filter((l) => l.length > 0 && !isChordOnlyLine(l));

    if (lines.length === 0) continue;

    // Detect explicit Refren block
    if (/^ref(?:ren)?\.?\s*[:\-]?\s*$/i.test(lines[0]) && lines.length > 1) {
      const refLines = lines.slice(1);
      if (!refrain) refrain = refLines;
      verses.push(refLines);
    } else if (/^ref(?:ren)?\.?\s*[:\-]\s*(.+)$/i.test(lines[0])) {
      const first = lines[0].replace(/^ref(?:ren)?\.?\s*[:\-]\s*/i, '').trim();
      const refLines = [first, ...lines.slice(1)].filter(Boolean);
      if (!refrain) refrain = refLines;
      verses.push(refLines);
    } else {
      verses.push(lines);
    }
  }

  if (!title || verses.length === 0) return null;

  const entry = {
    id: slugifyPl(title),
    title: title.trim(),
    verses,
  };
  if (refrain) entry.refrain = refrain;
  return entry;
}

export function extractIndexLinks(indexHtml) {
  const seen = new Set();
  const links = [];
  const re = /<a\s+href="(\/(\d+)-([^"]+)\.html)">([^<]+)<\/a>/gi;
  let m;
  while ((m = re.exec(indexHtml)) !== null) {
    const href = m[1];
    if (seen.has(href)) continue;
    seen.add(href);
    links.push({
      href,
      siteId: Number(m[2]),
      slug: m[3],
      title: decodeEntities(m[4]).trim(),
    });
  }
  return links;
}

async function main() {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.mkdirSync(SEED_DIR, { recursive: true });

  const indexFile = path.join(RAW_DIR, 'index.html');
  let indexHtml;
  if (fs.existsSync(indexFile) && fs.statSync(indexFile).size > 1000) {
    indexHtml = fs.readFileSync(indexFile, 'utf8');
    console.log(`[crawl] Using cached index (${indexHtml.length} B)`);
  } else {
    if (PARSE_ONLY) throw new Error('No cached index.html for --parse-only');
    console.log('[crawl] Fetching index https://koledy.eu/ ...');
    indexHtml = await politeFetch(`${BASE_URL}/`);
    fs.writeFileSync(indexFile, indexHtml, 'utf8');
  }

  const links = extractIndexLinks(indexHtml);
  console.log(`[crawl] Found ${links.length} carol links`);

  let fetched = 0;
  let cached = 0;
  let failed = 0;
  const bySlug = new Map();

  for (let i = 0; i < links.length; i += 1) {
    const item = links[i];
    const safeName = `${item.siteId}-${item.slug.replace(/[^a-zA-Z0-9_-]/g, '_')}.html`;
    const rawPath = path.join(RAW_DIR, safeName);

    let html;
    if (fs.existsSync(rawPath) && fs.statSync(rawPath).size > 200) {
      html = fs.readFileSync(rawPath, 'utf8');
      cached += 1;
    } else if (PARSE_ONLY) {
      continue;
    } else {
      try {
        html = await politeFetch(`${BASE_URL}${item.href}`);
        fs.writeFileSync(rawPath, html, 'utf8');
        fetched += 1;
        if (fetched % 25 === 0) {
          console.log(`[crawl] Progress: ${i + 1}/${links.length} (fetched=${fetched}, cached=${cached})`);
        }
      } catch (err) {
        failed += 1;
        console.error(`[crawl] Failed ${item.href}: ${err.message}`);
        continue;
      }
    }

    const carol = parseCarolHtml(html, item.title);
    if (!carol) continue;

    // Skip the 5 hand-timed carols (kept byte-identical in public/js/carols.js)
    if (HAND_TIMED_SLUGS.has(carol.id)) {
      continue;
    }

    const uid = carol.id || `koleda-${item.siteId}`;
    carol.id = uid;

    // Deduplicate identical titles/slugs: keep the version with more verses (tie-break: more text)
    const prev = bySlug.get(uid);
    if (prev) {
      const prevLen = prev.verses.reduce((s, v) => s + v.join('').length, 0);
      const currLen = carol.verses.reduce((s, v) => s + v.join('').length, 0);
      if (carol.verses.length > prev.verses.length || (carol.verses.length === prev.verses.length && currLen > prevLen)) {
        bySlug.set(uid, carol);
      }
    } else {
      bySlug.set(uid, carol);
    }
  }

  // Sort alphabetically by Polish title and assign stable numeric ids starting at 100
  const parsed = Array.from(bySlug.values());
  parsed.sort((a, b) => a.title.localeCompare(b.title, 'pl'));
  const output = parsed.map((c, idx) => ({
    n: 100 + idx,
    ...c,
  }));

  const json = JSON.stringify(output);
  fs.writeFileSync(SEED_FILE, json, 'utf8');

  const rawBytes = Buffer.byteLength(json, 'utf8');
  const gzBytes = zlib.gzipSync(json, { level: 9 }).length;
  const brBytes = zlib.brotliCompressSync(json, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;

  console.log(`[crawl] Done! fetched=${fetched} cached=${cached} failed=${failed}`);
  console.log(`[crawl] Wrote ${output.length} carols to server/seed/koledy.json (5 hand-timed excluded)`);
  console.log(`[crawl] Pack size: raw=${rawBytes} B (${(rawBytes / 1024).toFixed(1)} KB) | gzip=${gzBytes} B (${(gzBytes / 1024).toFixed(1)} KB) | brotli=${brBytes} B (${(brBytes / 1024).toFixed(1)} KB)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
