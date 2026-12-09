// Single content-derived build stamp for automatic updates (REQ-autoupdate).
// Release version comes from package.json; the 8-hex-char stamp is a SHA-256 of every client asset
// under public/ plus the release version. Any byte change produces a new stamp automatically with
// zero hand-bumped VERSION strings and zero version mixing across shell and /admin assets.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSET_EXT = /\.(html|css|js|mjs|svg|png|webmanifest)$/i;

/** Read the release version (e.g. "0.17.3") from package.json. */
export function readPackageVersion(pkgPath = path.join(ROOT, 'package.json')) {
  try {
    const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const v = String(raw.version || '').trim();
    return v || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** Recursively collect relative POSIX paths of client assets in publicDir, sorted deterministically. */
export function collectAssetFiles(publicDir) {
  const out = [];
  function walk(dir, prefix) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, rel);
      else if (ent.isFile() && ASSET_EXT.test(ent.name)) out.push(rel);
    }
  }
  walk(publicDir, '');
  return out;
}

/**
 * Compute `{ version, stamp, build }` from package.json + every asset byte in publicDir.
 * @param {string} publicDir
 * @param {{pkgPath?:string}} [opts]
 */
export function computeBuildInfo(publicDir, { pkgPath = path.join(ROOT, 'package.json') } = {}) {
  const version = readPackageVersion(pkgPath);
  const files = collectAssetFiles(publicDir);
  const h = crypto.createHash('sha256');
  h.update(`ver:${version}\0`);
  for (const rel of files) {
    h.update(rel);
    h.update('\0');
    h.update(fs.readFileSync(path.join(publicDir, rel)));
    h.update('\0');
  }
  const stamp = h.digest('hex').slice(0, 8);
  return { version, stamp, build: `${version}+${stamp}` };
}

/**
 * Memoized build info tracker. Re-stats files at most once per `checkIntervalMs` so hot edits or
 * in-place deploys update the stamp automatically without re-hashing unchanged files.
 * @param {string} publicDir
 * @param {{pkgPath?:string, checkIntervalMs?:number}} [opts]
 */
export function createBuildStampTracker(publicDir, { pkgPath = path.join(ROOT, 'package.json'), checkIntervalMs = 250 } = {}) {
  let lastCheck = 0;
  let lastSig = '';
  let cached = null;

  function statSig() {
    const files = collectAssetFiles(publicDir);
    const parts = [];
    try {
      const pst = fs.statSync(pkgPath);
      parts.push(`pkg:${pst.mtimeMs}:${pst.size}`);
    } catch {
      parts.push('pkg:0:0');
    }
    for (const rel of files) {
      try {
        const st = fs.statSync(path.join(publicDir, rel));
        parts.push(`${rel}:${st.mtimeMs}:${st.size}:${st.ctimeMs}`);
      } catch {
        parts.push(`${rel}:0:0:0`);
      }
    }
    return parts.join('|');
  }

  function getInfo(force = false) {
    const now = Date.now();
    if (!force && cached && now - lastCheck < checkIntervalMs) return cached;
    lastCheck = now;
    const sig = statSig();
    if (!force && cached && sig === lastSig) return cached;
    lastSig = sig;
    cached = computeBuildInfo(publicDir, { pkgPath });
    return cached;
  }

  // Warm once at startup
  getInfo(true);
  return { getInfo };
}

/**
 * Stamp index.html with variant, release version, build stamp, and `?v=<stamp>` on shell assets.
 * @param {string} html
 * @param {{variant:string, version:string, stamp:string}} info
 */
export function stampIndexHtml(html, { variant, version, stamp }) {
  let out = html.replace(/<html\b([^>]*)>/i, (m, attrs) => {
    const cleaned = attrs
      .replace(/\sdata-v="[^"]*"/g, '')
      .replace(/\sdata-ver="[^"]*"/g, '')
      .replace(/\sdata-build="[^"]*"/g, '');
    return `<html${cleaned} data-v="${variant}" data-ver="${version}" data-build="${stamp}">`;
  });
  out = out.replace(/href="\/styles\.css(?:\?v=[^"]*)?"/, `href="/styles.css?v=${stamp}"`);
  out = out.replace(/'\/js\/shell\.js(?:\?v=[^']*)?'/, `'/js/shell.js?v=${stamp}'`);
  out = out.replace(/load\('\?r=' \+ Date\.now\(\)\)/, "load('&r=' + Date.now())");
  out = out.replace(/cantare-pwa-__BUILD_STAMP__/g, `cantare-pwa-${stamp}`);
  return out;
}

/**
 * Stamp sw.js with the content build stamp and `?v=<stamp>` on precached HTML/CSS/JS shell assets.
 * Icons stay unversioned in SHELL because manifest/logo reference them directly; `cache: 'reload'`
 * still fetches fresh copies into each new versioned SHELL_CACHE.
 * @param {string} swSource
 * @param {{version:string, stamp:string}} info
 */
export function stampSwJs(swSource, { version, stamp }) {
  const swVer = `${version}-${stamp}`;
  let out = swSource.replace(/const VERSION = '[^']*';/, `const VERSION = '${swVer}';`);
  out = out.replace(/const STAMP = '[^']*';/, `const STAMP = '${stamp}';`);
  out = out.replace(/const SHELL = \[([\s\S]*?)\];/, (full, body) => {
    const stampedBody = body.replace(/'(\/(?:index\.html|styles\.css|js\/[\w-]+\.js))(?:\?v=[^']*)?'/g, (_, p) => `'${p}?v=${stamp}'`);
    return `const SHELL = [${stampedBody}];`;
  });
  return out;
}

/**
 * Stamp admin.html with release version, build stamp, and `?v=<stamp>` on /js/admin.js.
 * @param {string} html
 * @param {{version:string, stamp:string}} info
 */
export function stampAdminHtml(html, { version, stamp }) {
  let out = html.replace(/<html\b([^>]*)>/i, (m, attrs) => {
    const cleaned = attrs.replace(/\sdata-ver="[^"]*"/g, '').replace(/\sdata-build="[^"]*"/g, '');
    return `<html${cleaned} data-ver="${version}" data-build="${stamp}">`;
  });
  out = out.replace(/src="\/js\/admin\.js(?:\?v=[^"]*)?"/, `src="/js/admin.js?v=${stamp}"`);
  out = out.replace(
    /(<div[^>]*id="admin-version"[^>]*>)[^<]*(<\/div>)/,
    `$1v${version} (${stamp})$2`
  );
  // Fallback if admin-version id isn't yet present on disk
  out = out.replace(
    /(<div style="margin-top: 8px; opacity: 0\.6; font-family: monospace;">)v\d+(<\/div>)/,
    `$1v${version} (${stamp})$2`
  );
  return out;
}

/**
 * Rewrite relative local ES module imports (`from './x.js'` and `import('./x.js')`) to carry `?v=<stamp>`
 * so neither the singer shell nor /admin can ever mix cached JS modules from different builds.
 * External CDN URLs (e.g. tesseract) do not start with `./` and are untouched.
 * @param {string} jsSource
 * @param {string} stamp
 */
export function stampJsImports(jsSource, stamp) {
  return jsSource.replace(
    /(\bfrom\s+|\bimport\s*\(\s*)(['"])(\.\/[\w-]+\.js)(?:\?v=[^'"]*)?\2/g,
    `$1$2$3?v=${stamp}$2`
  );
}
