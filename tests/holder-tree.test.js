// G8 (owner request 12:42): /admin's tree marks the device that conducts now with „prowadzi”.
// The tree learns the holder from admin_session on the admin socket: on subscribe and on every change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from './helpers.js';
import { holderMark } from '../public/js/tree-layout.js';
import { DEFAULT_LABELS, setLabelOverrides, t } from '../public/js/labels.js';

const KEY = 'holder-key';
const H = { 'x-admin-key': KEY, 'Content-Type': 'application/json' };
const send = (ws, m) => ws.send(JSON.stringify(m));
const post = (srv, path, body = {}) => fetch(`${srv.base}${path}`, { method: 'POST', headers: H, body: JSON.stringify(body) });

async function member(srv, rootToken) {
  const r = await srv.openWs();
  send(r, { type: 'auth_member', memberToken: rootToken });
  const qr = (await r.nextMsg((m) => m.type === 'member_authed')).profile.qrToken;
  r.close();
  const ws = await srv.openWs();
  send(ws, { type: 'claim_invite', token: qr, method: 'qr', anonymous: true });
  const adm = await ws.nextMsg((m) => m.type === 'invite_admitted');
  await ws.nextMsg((m) => m.type === 'session_joined');
  return { ws, id: adm.profile.id, memberToken: adm.memberToken };
}

test('G8: the admin socket hears who conducts on subscribe, assign, borrow, reclaim, disconnect and reconnect, each within 1 s', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
    const a = await member(srv, g.rootMemberToken);
    const b = await member(srv, g.rootMemberToken);
    const admin = await srv.openWs();
    // Next admin_session matching `want`, and how long it took.
    const hear = async (want) => {
      const t0 = Date.now();
      const m = await admin.nextMsg((x) => x.type === 'admin_session' && want(x));
      assert.ok(Date.now() - t0 < 1000, `heard in ${Date.now() - t0} ms`);
      return m;
    };

    send(admin, { type: 'admin_subscribe', adminKey: KEY });
    const first = await hear(() => true);
    assert.equal(first.holderConnected, false, 'nobody conducts yet');
    assert.equal(first.holderMemberId, null);

    await post(srv, '/api/admin/assign-conductor', { memberId: a.id });
    assert.equal((await hear((x) => x.holderConnected)).holderMemberId, a.id, 'assign: A is marked');

    send(a.ws, { type: 'handoff_create' });
    const ticket = (await a.ws.nextMsg((m) => m.type === 'handoff_ticket' || m.ticket)).ticket;
    send(b.ws, { type: 'handoff_claim', ticket });
    const lent = await hear((x) => x.holder === 'borrower');
    assert.equal(lent.holderMemberId, b.id, 'lent: the borrower is the one marked');

    await post(srv, '/api/admin/reclaim');
    const none = await hear((x) => !x.holderConnected);
    assert.equal(none.holderMemberId, null, 'reclaim: nobody is marked');

    // A second admin page opened now starts with the same answer.
    await post(srv, '/api/admin/assign-conductor', { memberId: b.id });
    await hear((x) => x.holderMemberId === b.id);
    const owned = await b.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    const admin2 = await srv.openWs();
    send(admin2, { type: 'admin_subscribe', adminKey: KEY });
    assert.equal((await admin2.nextMsg((x) => x.type === 'admin_session')).holderMemberId, b.id);

    b.ws.close();
    assert.equal((await hear((x) => !x.holderConnected)).holderMemberId, null, 'holder gone: the mark goes');

    // The conductor's phone reconnects (screen woke up): marked again without any other event.
    const b2 = await srv.openWs();
    send(b2, { type: 'auth_member', memberToken: b.memberToken, ownerToken: owned.ownerToken });
    assert.equal((await hear((x) => x.holderConnected)).holderMemberId, b.id, 'holder back: marked again');
    b2.close();
    admin.close();
    admin2.close();
    a.ws.close();
  } finally {
    await srv.stop();
  }
});

test('G8: the mark is a ring plus the editable label „prowadzi”, in the named and the „Tylko diody” view', async () => {
  assert.equal(DEFAULT_LABELS['admin.tree.holder'], 'prowadzi');
  setLabelOverrides({ 'admin.tree.holder': 'dyryguje' });
  assert.equal(t('admin.tree.holder'), 'dyryguje');
  setLabelOverrides({});

  for (const [r, diodes] of [[20, false], [5, true]]) {
    const svg = holderMark(r, diodes, 'prowadzi');
    const ringR = Number(/class="holder-ring" r="(\d+)"/.exec(svg)[1]);
    assert.ok(ringR > r + (diodes ? 3 : 5), 'outside the on-screen ring');
    assert.match(svg, /<text class="holder-label"[^>]*>prowadzi<\/text>/);
  }
  const y = (s) => Number(/y="(\d+)"/.exec(s)[1]);
  assert.equal(y(holderMark(5, true, 'x', 8)) - y(holderMark(5, true, 'x')), 8, 'label clears a „+N” line');

  const js = await readFile(new URL('../public/js/admin.js', import.meta.url), 'utf8');
  assert.match(js, /holderMark\(r, diodes, esc\(t\('admin\.tree\.holder'\)\)/, 'same mark in both views, label escaped');
  assert.match(js, /msg\.holderConnected \? msg\.holderMemberId \|\| null : null/, 'only a connected holder is marked');
  const draw = js.slice(js.indexOf('function renderGraph('), js.indexOf('// One delegated listener instead of one per node.'));
  assert.ok(draw.length > 500 && !/ownerMemberId/.test(draw), 'no separate owner marking in the tree');
  const html = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
  assert.equal((html.match(/id="legend-holder"/g) || []).length, 1, 'one legend line');
  assert.match(html, /\.holder-ring \{/);
});
