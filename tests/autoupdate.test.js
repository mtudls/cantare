// Automatic updates (REQ-autoupdate): build stamp, version endpoint, 304s, asset stamping, admin dirty guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './helpers.js';
import {
  computeBuildInfo,
  createBuildStampTracker,
  stampIndexHtml,
  stampSwJs,
  stampAdminHtml,
  stampJsImports,
} from '../server/build-stamp.js';
import { createAdminUpdateController } from '../public/js/admin-autoupdate.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeTempPublic() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-stamp-'));
  const pub = path.join(dir, 'public');
  fs.mkdirSync(path.join(pub, 'js'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'test', version: '0.17.3' }));
  fs.writeFileSync(path.join(pub, 'index.html'), '<html lang="pl"><link rel="stylesheet" href="/styles.css" /><script>load(\'?r=\' + Date.now()); s.src = \'/js/shell.js\' + q;</script></html>');
  fs.writeFileSync(path.join(pub, 'styles.css'), 'body { color: #fff; }\n');
  fs.writeFileSync(path.join(pub, 'js/shell.js'), "import('./audio.js');\n");
  fs.writeFileSync(path.join(pub, 'admin.html'), '<html lang="pl"><div id="admin-version">v0.0.0</div><script type="module" src="/js/admin.js"></script></html>');
  fs.writeFileSync(path.join(pub, 'js/admin.js'), "import { layoutTree } from './tree-layout.js';\nimport('./admin-labels.js');\n");
  return { dir, pub, pkgPath: path.join(dir, 'package.json') };
}

test('AU1: computeBuildInfo produces deterministic 8-hex stamp that changes on any 1-byte asset or version change', () => {
  const { dir, pub, pkgPath } = makeTempPublic();
  try {
    const a = computeBuildInfo(pub, { pkgPath });
    const b = computeBuildInfo(pub, { pkgPath });
    assert.equal(a.version, '0.17.3');
    assert.match(a.stamp, /^[0-9a-f]{8}$/);
    assert.equal(a.build, `0.17.3+${a.stamp}`);
    assert.deepEqual(a, b);

    // 1-byte change in CSS changes stamp with no manual version bump
    fs.writeFileSync(path.join(pub, 'styles.css'), 'body { color: #ffe; }\n');
    const c = computeBuildInfo(pub, { pkgPath });
    assert.notEqual(c.stamp, a.stamp);
    assert.equal(c.version, '0.17.3');

    // 1-byte change in an admin script also changes stamp
    fs.writeFileSync(path.join(pub, 'js/admin.js'), "import { layoutTree } from './tree-layout.js';\nimport('./admin-labels.js'); // x\n");
    const d = computeBuildInfo(pub, { pkgPath });
    assert.notEqual(d.stamp, c.stamp);

    // Bumping package.json patch version changes both version and stamp
    fs.writeFileSync(pkgPath, JSON.stringify({ name: 'test', version: '0.17.4' }));
    const e = computeBuildInfo(pub, { pkgPath });
    assert.equal(e.version, '0.17.4');
    assert.notEqual(e.stamp, d.stamp);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AU1: createBuildStampTracker detects live file modifications automatically', () => {
  const { dir, pub, pkgPath } = makeTempPublic();
  try {
    const tracker = createBuildStampTracker(pub, { pkgPath, checkIntervalMs: 0 });
    const before = tracker.getInfo();
    fs.writeFileSync(path.join(pub, 'js/shell.js'), "import('./audio.js'); // N+1\n");
    const after = tracker.getInfo();
    assert.notEqual(after.stamp, before.stamp);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AU1: stamp helpers inject matching build stamp into index.html, sw.js, admin.html and local JS imports', () => {
  const info = { variant: '2', version: '0.17.3', stamp: 'deadbeef' };

  const idx = stampIndexHtml(
    '<html lang="pl"><link rel="stylesheet" href="/styles.css" /><script>if (tries === 1) load(\'?r=\' + Date.now()); s.src = \'/js/shell.js\' + q;</script></html>',
    info
  );
  assert.match(idx, /data-v="2"/);
  assert.match(idx, /data-ver="0\.17\.3"/);
  assert.match(idx, /data-build="deadbeef"/);
  assert.ok(idx.includes('href="/styles.css?v=deadbeef"'));
  assert.ok(idx.includes("'/js/shell.js?v=deadbeef'"));
  assert.ok(idx.includes("load('&r=' + Date.now())"));

  const sw = stampSwJs(
    "const VERSION = '__BUILD_STAMP__';\nconst STAMP = '__STAMP__';\nconst SHELL = [\n  '/index.html',\n  '/styles.css',\n  '/icons/icon.svg',\n  '/js/shell.js',\n  '/js/audio.js',\n];\n",
    info
  );
  assert.ok(sw.includes("const VERSION = '0.17.3-deadbeef';"));
  assert.ok(sw.includes("const STAMP = 'deadbeef';"));
  assert.ok(sw.includes("'/index.html?v=deadbeef'"));
  assert.ok(sw.includes("'/styles.css?v=deadbeef'"));
  assert.ok(sw.includes("'/js/shell.js?v=deadbeef'"));
  assert.ok(sw.includes("'/js/audio.js?v=deadbeef'"));
  assert.ok(sw.includes("'/icons/icon.svg'"));

  const adm = stampAdminHtml(
    '<html lang="pl"><div id="admin-version">v0</div><script type="module" src="/js/admin.js?v=0172"></script></html>',
    info
  );
  assert.match(adm, /data-ver="0\.17\.3"/);
  assert.match(adm, /data-build="deadbeef"/);
  assert.ok(adm.includes('src="/js/admin.js?v=deadbeef"'));
  assert.ok(adm.includes('>v0.17.3 (deadbeef)<'));

  const js = stampJsImports(
    "import { t } from './labels.js?v=0172';\nimport { x } from \"./qr.js\";\nimport('./admin-carols.js');\nimport('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js');\n",
    'deadbeef'
  );
  assert.ok(js.includes("from './labels.js?v=deadbeef'"));
  assert.ok(js.includes('from "./qr.js?v=deadbeef"'));
  assert.ok(js.includes("import('./admin-carols.js?v=deadbeef')"));
  assert.ok(js.includes("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js'"));
});

test('AU2: /api/version and /sw.js return 304 on matching ETag and flip automatically on a 1-byte asset edit', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-au2-'));
  const pubCopy = path.join(tmp, 'public');
  fs.cpSync(path.join(REPO_ROOT, 'public'), pubCopy, { recursive: true });
  const srv = await startServer({ PUBLIC_DIR: pubCopy, ENV_FILE: '/nonexistent' });
  try {
    // 1. /api/version returns version + stamp + strong ETag -> 304 on repeat
    const v1Res = await fetch(`${srv.base}/api/version`);
    assert.equal(v1Res.status, 200);
    assert.equal(v1Res.headers.get('cache-control'), 'no-cache');
    const v1Etag = v1Res.headers.get('etag');
    assert.ok(v1Etag);
    const v1 = await v1Res.json();
    assert.equal(v1.ok, true);
    assert.match(v1.version, /^\d+\.\d+\.\d+$/);
    assert.match(v1.stamp, /^[0-9a-f]{8}$/);
    const v1Repeat = await fetch(`${srv.base}/api/version`, { headers: { 'if-none-match': v1Etag } });
    assert.equal(v1Repeat.status, 304);

    // 2. /sw.js returns no-cache + strong ETag -> 304 on repeat, and contains the matching stamp
    const sw1Res = await fetch(`${srv.base}/sw.js`);
    assert.equal(sw1Res.status, 200);
    assert.equal(sw1Res.headers.get('cache-control'), 'no-cache');
    const sw1Etag = sw1Res.headers.get('etag');
    assert.ok(sw1Etag);
    const sw1Body = await sw1Res.text();
    assert.ok(sw1Body.includes(`'${v1.version}-${v1.stamp}'`), 'sw.js VERSION carries build stamp');
    assert.ok(sw1Body.includes(`'/js/shell.js?v=${v1.stamp}'`), 'sw.js precaches stamped shell.js');
    const sw1Repeat = await fetch(`${srv.base}/sw.js`, { headers: { 'if-none-match': sw1Etag } });
    assert.equal(sw1Repeat.status, 304);

    // 3. index.html, admin.html, and JS modules all carry the exact same stamp (no version mixing)
    const idxHtml = await (await fetch(`${srv.base}/`)).text();
    assert.ok(idxHtml.includes(`data-ver="${v1.version}"`));
    assert.ok(idxHtml.includes(`data-build="${v1.stamp}"`));
    assert.ok(idxHtml.includes(`/styles.css?v=${v1.stamp}`));
    assert.ok(idxHtml.includes(`/js/shell.js?v=${v1.stamp}`));

    const admHtml = await (await fetch(`${srv.base}/admin`)).text();
    assert.ok(admHtml.includes(`data-ver="${v1.version}"`));
    assert.ok(admHtml.includes(`data-build="${v1.stamp}"`));
    assert.ok(admHtml.includes(`/js/admin.js?v=${v1.stamp}`));

    const admJs = await (await fetch(`${srv.base}/js/admin.js?v=${v1.stamp}`)).text();
    assert.ok(admJs.includes(`./tree-layout.js?v=${v1.stamp}`));
    assert.ok(admJs.includes(`./admin-labels.js?v=${v1.stamp}`));
    assert.ok(admJs.includes(`./admin-session.js?v=${v1.stamp}`));
    assert.ok(admJs.includes(`./admin-carols.js?v=${v1.stamp}`));

    // 4. Deploy N+1 (1-byte change in styles.css, no manual version bump)
    await new Promise((r) => setTimeout(r, 300)); // past buildTracker checkIntervalMs
    fs.appendFileSync(path.join(pubCopy, 'styles.css'), '\n/* n+1 */\n');

    const v2Res = await fetch(`${srv.base}/api/version`, { headers: { 'if-none-match': v1Etag } });
    assert.equal(v2Res.status, 200);
    const v2 = await v2Res.json();
    assert.notEqual(v2.stamp, v1.stamp);

    const sw2Res = await fetch(`${srv.base}/sw.js`, { headers: { 'if-none-match': sw1Etag } });
    assert.equal(sw2Res.status, 200);
    assert.notEqual(sw2Res.headers.get('etag'), sw1Etag);
    const sw2Body = await sw2Res.text();
    assert.ok(sw2Body.includes(`'/js/shell.js?v=${v2.stamp}'`));

    const admHtml2 = await (await fetch(`${srv.base}/admin`)).text();
    assert.ok(admHtml2.includes(`/js/admin.js?v=${v2.stamp}`));
  } finally {
    await srv.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('AU3: admin autoupdate uses ETag 304, reloads when clean, and defers reload while forms/labels/OCR are dirty', async () => {
  let reloads = 0;
  const seenEtags = [];
  let serverResponse = { status: 304 };

  const ctrl = createAdminUpdateController({
    initialBuild: '0.17.3+11111111',
    fetchVersion: async (etag) => {
      seenEtags.push(etag);
      return serverResponse;
    },
    reload: () => {
      reloads += 1;
    },
  });

  // 1. 304 unchanged -> no reload, sent initial ETag
  await ctrl.checkNow();
  assert.equal(seenEtags[0], '"0.17.3+11111111"');
  assert.equal(reloads, 0);
  assert.equal(ctrl.hasPendingUpdate(), false);

  // 2. Mark two editors dirty (labels + carols/OCR), deploy N+1 -> must NOT reload
  ctrl.setDirty('labels', true);
  ctrl.setDirty('carols', true);
  serverResponse = { status: 200, build: '0.17.3+22222222', etag: '"0.17.3+22222222"' };
  await ctrl.checkNow();
  assert.equal(ctrl.hasPendingUpdate(), true);
  assert.equal(reloads, 0, 'dirty admin panel must never reload');

  // 3. Save labels -> still dirty because carols/OCR is dirty -> must NOT reload yet
  ctrl.notifySaved('labels');
  assert.equal(ctrl.isDirty(), true);
  assert.equal(reloads, 0);

  // 4. Save carols -> panel now clean -> reloads immediately once
  ctrl.notifySaved('carols');
  assert.equal(ctrl.isDirty(), false);
  assert.equal(reloads, 1);

  // 5. Clean panel reloads immediately on version bump
  let cleanReloads = 0;
  const cleanCtrl = createAdminUpdateController({
    initialBuild: '0.17.3+11111111',
    fetchVersion: async () => ({ status: 200, build: '0.17.3+33333333', etag: '"0.17.3+33333333"' }),
    reload: () => {
      cleanReloads += 1;
    },
  });
  await cleanCtrl.checkNow();
  assert.equal(cleanReloads, 1);
});
