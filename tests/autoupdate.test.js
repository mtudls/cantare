// Automatic updates (REQ-autoupdate): build stamp, version endpoint, 304s, asset stamping, admin dirty guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeBuildInfo,
  createBuildStampTracker,
  stampIndexHtml,
  stampSwJs,
  stampAdminHtml,
  stampJsImports,
} from '../server/build-stamp.js';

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
