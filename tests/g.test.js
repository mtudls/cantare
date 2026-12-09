import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { layoutTree } from '../public/js/tree-layout.js';

const html = fs.readFileSync('public/admin.html', 'utf8');
const js = fs.readFileSync('public/js/admin.js', 'utf8');

test('G1 admin login exchanges a PIN for a token and does not store the PIN', () => {
  assert.match(html, /id="admin-pin-input"/);
  assert.match(html, /PIN administratora/);
  assert.doesNotMatch(html, /ADMIN_KEY/);
  assert.match(js, /\/api\/admin\/login/);
  assert.match(js, /x-admin-token/);
  assert.match(js, /adminToken:\s*token/);
  assert.match(js, /cantare_admin_token_v1/);
  assert.doesNotMatch(js, /x-admin-key/);
  assert.doesNotMatch(js, /carmen_admin_key_v1/);
  assert.doesNotMatch(js, /localStorage\.setItem\(\s*ADMIN_TOKEN_STORAGE\s*,\s*pin\s*\)/);
  assert.doesNotMatch(`${html}\n${js}`, /pok[oó]j/i);
});

function wide(n) {
  const nodes = [{ id: 'root', parentId: null }];
  for (let i = 0; i < n; i += 1) nodes.push({ id: `c${String(i).padStart(4, '0')}`, parentId: 'root' });
  return nodes;
}

function assertTree(nodes) {
  const layout = layoutTree(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pos = new Map(layout.placed.map((p) => [p.id, p]));
  assert.equal(layout.placed.length, nodes.length);
  assert.ok(layout.trunk.y > Math.max(...layout.placed.map((p) => p.y)));
  for (const row of layout.rows) assert.ok(row.length <= 2 * layout.rows.indexOf(row) + 1);
  for (const n of nodes) {
    if (n.parentId == null) continue;
    const child = pos.get(n.id);
    const parent = pos.get(n.parentId);
    assert.ok(parent, `parent placed for ${n.id}`);
    assert.ok(child.y > parent.y);
    assert.notEqual(child.row, parent.row);
    assert.ok(byId.has(n.parentId));
  }
  return layout;
}

test('G2 one node is the star, with a trunk below', () => {
  const layout = assertTree([{ id: 'root', parentId: null }]);
  assert.equal(layout.rows.length, 1);
  assert.equal(layout.placed[0].row, 0);
  assert.equal(layout.placed[0].x, layout.width / 2);
});

test('G2 a 30-wide and a 500-wide graph keep children below the parent', () => {
  const a = assertTree(wide(30));
  assert.ok(a.rows[0].length === 1);
  assert.ok(a.rows.slice(1).reduce((s, r) => s + r.length, 0) === 30);
  const b = assertTree(wide(500));
  assert.equal(b.placed.length, 501);
  assert.ok(b.rows.length < 40);
});

test('G3 tree render: diodes toggle, visibility ring, legend below the tree, collapse above 2000', async () => {
  const { collapseDeep } = await import('../public/js/tree-layout.js');
  const h = fs.readFileSync('public/admin.html', 'utf8');
  const j = fs.readFileSync('public/js/admin.js', 'utf8');
  assert.match(h, /id="diodes-toggle"/);
  assert.match(h, /Tylko diody/);
  assert.ok(h.indexOf('id="tree-svg"') < h.indexOf('class="legend"'), 'legend sits below the tree');
  assert.match(h, /Aplikacja otwarta na ekranie/);
  assert.match(j, /n\.online && n\.visible/);
  assert.match(j, /edge-qr/);
  const nodes = [{ id: 'r', parentId: null }];
  for (let i = 0; i < 5000; i += 1) nodes.push({ id: `n${i}`, parentId: i < 20 ? 'r' : `n${Math.floor(i / 4)}` });
  const c = collapseDeep(nodes);
  assert.equal(c.collapsed, true);
  assert.equal(c.nodes.length + c.hidden, nodes.length);
  assert.equal(c.nodes.reduce((a, n) => a + (n.hiddenCount || 0), 0), c.hidden);
  assert.equal(collapseDeep(nodes.slice(0, 100)).collapsed, false);
  // orphan is kept under the star, layout stays O(n)
  const l = layoutTree([{ id: 'r', parentId: null }, { id: 'o', parentId: 'gone' }]);
  assert.equal(l.placed.length, 2);
});

test('G6 laptop tabs; carols panel mounts lazily (admin-carols not imported up front)', () => {
  const h = fs.readFileSync('public/admin.html', 'utf8');
  const j = fs.readFileSync('public/js/admin.js', 'utf8');
  for (const t of ['tree', 'session', 'carols', 'labels']) assert.match(h, new RegExp(`data-tab="${t}"`));
  assert.match(h, /id="carols-panel"/);
  assert.match(j, /import\('\.\/admin-carols\.js'\)/);
  assert.doesNotMatch(j, /^import .*admin-carols/m);
  assert.doesNotMatch(h, /admin-carols\.js/);
});

test('G4 session panel: schedule, lead presets, admin colour check, owner QR, reclaim (lazy module)', () => {
  const m = fs.readFileSync('public/js/admin-session.js', 'utf8');
  const j = fs.readFileSync('public/js/admin.js', 'utf8');
  assert.match(j, /import\('\.\/admin-session\.js(\?v=\w+)?'\)/);
  for (const ep of ['/api/admin/session', '/api/admin/color-check', '/api/admin/owner-ticket', '/api/admin/reclaim']) assert.ok(m.includes(ep), ep);
  assert.match(m, /id="ss-sync"/);
  assert.ok(m.includes('opt.disabled = !sch.cueEnabled'), 'scale modes disabled unless the server enables them');
  assert.ok(m.includes("syncMode: $('ss-sync').value"));
  for (const ms of [3500, 30000, 45000, 60000]) assert.ok(m.includes(`ms: ${ms}`), String(ms));
  assert.match(m, /Odbierz prowadzenie/);
  assert.match(m, /location\.origin/);
  assert.doesNotMatch(m, /pok[oó]j/i);
});

test('G5 labels editor covers every default label key, guards pokój, lazy', async () => {
  const m = fs.readFileSync('public/js/admin-labels.js', 'utf8');
  const j = fs.readFileSync('public/js/admin.js', 'utf8');
  assert.match(j, /import\('\.\/admin-labels\.js(\?v=\w+)?'\)/);
  assert.match(m, /Object\.keys\(DEFAULT_LABELS\)/);
  assert.match(m, /\/api\/admin\/labels/);
  assert.match(m, /pok\[oó\]j/);
  const { DEFAULT_LABELS } = await import('../public/js/labels.js');
  assert.ok(Object.keys(DEFAULT_LABELS).length > 20);
});

test('G-fix root member token never travels in a URL', () => {
  const j = fs.readFileSync('public/js/admin.js', 'utf8');
  assert.doesNotMatch(j, /rootToken=/);
  assert.match(j, /const MEMBER_KEY = 'carmen_member_token_v1';/);
  assert.match(j, /if \(!stored\(MEMBER_KEY\) && rootMemberToken\) localStorage\.setItem\(MEMBER_KEY, rootMemberToken\);/, 'through storage, and never over an existing account');
  assert.match(fs.readFileSync('public/js/sync.js', 'utf8'), /MEMBER_STORAGE_KEY = 'carmen_member_token_v1'/);
});
