// S13 / D22: in-memory static cache. Each file is read once, compressed once (brotli q11 + gzip 9),
// and served with a strong ETag and 304s. A changed mtime (dev edits) recompresses on the next request.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const COMPRESSIBLE = /\.(html|js|mjs|css|json|webmanifest|svg|txt|map)$/i;
const MIN_COMPRESS = 512;

/** One cache entry per key (file path, or path + variant for transformed HTML). */
const cache = new Map();

function build(buf, ext) {
  const etag = `"${crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 16)}"`;
  const entry = { raw: buf, etag, br: null, gz: null };
  if (COMPRESSIBLE.test(ext) && buf.length >= MIN_COMPRESS) {
    entry.br = zlib.brotliCompressSync(buf, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
      },
    });
    entry.gz = zlib.gzipSync(buf, { level: 9 });
  }
  return entry;
}

/**
 * @param {string} filePath absolute path
 * @param {{key?:string, transform?:(text:string)=>string}} [opts]
 * @returns {{raw:Buffer, etag:string, br:Buffer|null, gz:Buffer|null}|null}
 */
export function getEntry(filePath, opts = {}) {
  let st;
  try {
    st = fs.statSync(filePath);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  const key = opts.key || filePath;
  const stamp = opts.stamp ?? null;
  const hit = cache.get(key);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size && hit.stamp === stamp) return hit;
  let buf = fs.readFileSync(filePath);
  if (opts.transform) buf = Buffer.from(opts.transform(buf.toString('utf8')), 'utf8');
  const entry = build(buf, path.extname(filePath));
  entry.mtimeMs = st.mtimeMs;
  entry.size = st.size;
  entry.stamp = stamp;
  cache.set(key, entry);
  return entry;
}

/** Pick the best encoding the client accepts. */
export function pickEncoding(entry, acceptEncoding = '') {
  const ae = String(acceptEncoding);
  if (entry.br && /\bbr\b/.test(ae)) return { body: entry.br, encoding: 'br' };
  if (entry.gz && /\bgzip\b/.test(ae)) return { body: entry.gz, encoding: 'gzip' };
  return { body: entry.raw, encoding: null };
}

/**
 * Serve with ETag/304 and content negotiation. Returns false if the file does not exist.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export function serveStatic(req, res, filePath, { contentType, cacheControl, key, transform, stamp } = {}) {
  const entry = getEntry(filePath, { key, transform, stamp });
  if (!entry) return false;
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    ETag: entry.etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (entry.br || entry.gz) headers.Vary = 'Accept-Encoding';
  const inm = req.headers['if-none-match'];
  if (inm && inm.split(/\s*,\s*/).some((t) => t.replace(/^W\//, '') === entry.etag)) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  const { body, encoding } = pickEncoding(entry, req.headers['accept-encoding']);
  if (encoding) headers['Content-Encoding'] = encoding;
  headers['Content-Length'] = String(body.length);
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}
