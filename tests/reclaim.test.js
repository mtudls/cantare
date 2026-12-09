// R-reclaim: „Odbierz prowadzenie” in /admin takes conducting away from EVERYONE (owner and borrower),
// a reconnect cannot regain it, open tickets die, and the owner ticket is single-use.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const KEY = 'reclaim-key';
const H = { 'x-admin-key': KEY };
const send = (ws, m) => ws.send(JSON.stringify(m));
const admin = async (srv, p) => (await fetch(`${srv.base}${p}`, { method: 'POST', headers: H })).json();

async function member(srv, rootToken, extra = {}) {
  const r = await srv.openWs();
  send(r, { type: 'auth_member', memberToken: rootToken });
  const qr = (await r.nextMsg((m) => m.type === 'member_authed')).profile.qrToken;
  r.close();
  const ws = await srv.openWs();
  send(ws, { type: 'claim_invite', token: qr, method: 'qr', anonymous: true });
  const adm = await ws.nextMsg((m) => m.type === 'invite_admitted');
  await ws.nextMsg((m) => m.type === 'session_joined');
  return { ws, memberToken: adm.memberToken, ...extra };
}

async function refused(ws) {
  send(ws, { type: 'leader_action', action: 'play', beat: -3 });
  const m = await ws.nextMsg((x) => x.type === 'error' || (x.type === 'state_sync' && x.state.isPlaying));
  return m.type === 'error';
}

test('R-reclaim: admin reclaim removes conducting from owner and borrower; reconnect cannot regain; tickets single-use', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();

    // --- owner set by the admin code, then admin reclaims from the owner
    const a = await member(srv, g.rootMemberToken);
    const t1 = await admin(srv, '/api/admin/owner-ticket');
    send(a.ws, { type: 'handoff_claim', ticket: t1.ticket });
    const owned = await a.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    assert.equal(owned.holder, 'you');

    // owner ticket is single-use
    const b = await member(srv, g.rootMemberToken);
    send(b.ws, { type: 'handoff_claim', ticket: t1.ticket });
    assert.equal((await b.ws.nextMsg((m) => m.type === 'error')).code, 'HANDOFF_INVALID');

    const tOpen = await admin(srv, '/api/admin/owner-ticket'); // still open when the admin reclaims
    const epoch0 = owned.epoch;
    const v1 = await admin(srv, '/api/admin/reclaim');
    assert.equal(v1.holderConnected, false, 'admin view: nobody conducts');
    assert.equal(v1.holder, 'owner');
    assert.equal(v1.ownerMemberId, null);
    assert.ok(v1.epoch > epoch0, 'epoch bumped');
    const gone = await a.ws.nextMsg((m) => m.type === 'baton' && m.epoch > epoch0);
    assert.equal(gone.holder, 'none');
    assert.equal(gone.ownerCanReclaim, false, 'ex-owner controls disappear at once');
    assert.ok(await refused(a.ws), 'ex-owner play refused');
    send(a.ws, { type: 'reclaim' });
    assert.equal((await a.ws.nextMsg((m) => m.type === 'error' && m.code === 'NOT_OWNER')).code, 'NOT_OWNER');

    // open owner ticket died with the reclaim
    send(b.ws, { type: 'handoff_claim', ticket: tOpen.ticket });
    assert.equal((await b.ws.nextMsg((m) => m.type === 'error')).code, 'HANDOFF_INVALID');

    // ex-owner reconnects with its old ownerToken: plain singer
    a.ws.close();
    const a2 = await srv.openWs();
    send(a2, { type: 'auth_member', memberToken: a.memberToken, ownerToken: owned.ownerToken });
    const back = await a2.nextMsg((m) => m.type === 'session_joined');
    assert.equal(back.role, 'singer');
    assert.equal(back.ownerCanReclaim, false);
    assert.notEqual(back.holder, 'you');
    assert.ok(await refused(a2));

    // --- new owner, lends to a borrower, admin reclaims from the borrower
    const t2 = await admin(srv, '/api/admin/owner-ticket');
    send(b.ws, { type: 'handoff_claim', ticket: t2.ticket });
    const owned2 = await b.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    assert.notEqual(owned2.ownerToken, owned.ownerToken);
    send(b.ws, { type: 'handoff_create' });
    const bt = await b.ws.nextMsg((m) => m.type === 'handoff_ticket');
    const c = await member(srv, g.rootMemberToken);
    send(c.ws, { type: 'handoff_claim', ticket: bt.ticket });
    const lent = await c.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you');
    assert.ok(lent.batonToken);
    await b.ws.nextMsg((m) => m.type === 'baton' && m.holder === 'other');

    const v2 = await admin(srv, '/api/admin/reclaim');
    assert.equal(v2.holderConnected, false);
    assert.equal(v2.holder, 'owner');
    const cGone = await c.ws.nextMsg((m) => m.type === 'baton' && m.epoch === v2.epoch);
    assert.equal(cGone.holder, 'none');
    const bGone = await b.ws.nextMsg((m) => m.type === 'baton' && m.epoch === v2.epoch);
    assert.equal(bGone.ownerCanReclaim, false);
    assert.equal(bGone.holder, 'none');
    assert.ok(await refused(c.ws), 'ex-borrower play refused');
    assert.ok(await refused(b.ws), 'ex-owner play refused');
    send(b.ws, { type: 'reclaim' });
    await b.ws.nextMsg((m) => m.type === 'error' && m.code === 'NOT_OWNER');

    // both reconnect with their old credentials: nothing comes back
    c.ws.close();
    b.ws.close();
    const c2 = await srv.openWs();
    send(c2, { type: 'auth_member', memberToken: c.memberToken, batonToken: lent.batonToken });
    assert.equal((await c2.nextMsg((m) => m.type === 'session_joined')).role, 'singer');
    const b2 = await srv.openWs();
    send(b2, { type: 'auth_member', memberToken: b.memberToken, ownerToken: owned2.ownerToken });
    const b2j = await b2.nextMsg((m) => m.type === 'session_joined');
    assert.equal(b2j.role, 'singer');
    assert.equal(b2j.ownerCanReclaim, false);

    // survives a restart (persisted session)
    await srv.restart();
    const b3 = await srv.openWs();
    send(b3, { type: 'auth_member', memberToken: b.memberToken, ownerToken: owned2.ownerToken });
    assert.equal((await b3.nextMsg((m) => m.type === 'session_joined')).role, 'singer');

    // a fresh code makes a new owner who can conduct
    const t3 = await admin(srv, '/api/admin/owner-ticket');
    send(b3, { type: 'handoff_claim', ticket: t3.ticket });
    const owned3 = await b3.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    assert.equal(owned3.holder, 'you');
    assert.equal(await refused(b3), false);
  } finally {
    await srv.stop();
  }
});

test('R-reclaim: „Nikt nie prowadzi” is an editable label used by the admin panel; admin scripts load past an old SW cache', async () => {
  const fs = await import('node:fs');
  const { DEFAULT_LABELS, t, setLabelOverrides } = await import('../public/js/labels.js');
  assert.equal(DEFAULT_LABELS['admin.holder.none'], 'Nikt nie prowadzi');
  assert.ok(DEFAULT_LABELS['admin.reclaim.done']);
  setLabelOverrides({ 'admin.holder.none': 'Brak prowadzącego' });
  assert.equal(t('admin.holder.none'), 'Brak prowadzącego');
  setLabelOverrides({});
  const src = fs.readFileSync(new URL('../public/js/admin-session.js', import.meta.url), 'utf8');
  assert.match(src, /t\('admin\.holder\.none'\)/);
  assert.match(src, /t\('admin\.reclaim\.done'\)/);
  assert.doesNotMatch(src, /nikt nie prowadzi/i);

  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    for (const u of ['/js/admin.js?v=0172', '/js/admin-session.js?v=0172', '/js/admin-labels.js?v=0172', '/js/labels.js?v=0172']) {
      const r = await fetch(srv.base + u);
      assert.equal(r.status, 200, u);
      assert.match(r.headers.get('content-type'), /javascript/);
    }
    const r = await fetch(`${srv.base}/api/admin/labels`, {
      method: 'POST',
      headers: { ...H, 'Content-Type': 'application/json' },
      body: JSON.stringify({ labels: { 'admin.holder.none': 'Brak prowadzącego' } }),
    });
    assert.equal(r.status, 200);
    const cfg = await (await fetch(`${srv.base}/api/config`)).json();
    assert.equal(cfg.labels['admin.holder.none'], 'Brak prowadzącego');
  } finally {
    await srv.stop();
  }
});

test('ADMIN 0.17.5 UX: „Odbierz” says what it does, and the preview keeps two lines so „Przejmij” never moves', async () => {
  const { readFile } = await import('node:fs/promises');
  const js = await readFile(new URL('../public/js/admin-session.js', import.meta.url), 'utf8');
  const { DEFAULT_LABELS } = await import('../public/js/labels.js');
  assert.match(DEFAULT_LABELS['admin.reclaim.hint'], /nikt nie będzie prowadził/);
  assert.match(js, /id="ss-reclaim-hint"/);
  assert.match(js, /t\('admin\.reclaim\.hint'\)/);
  assert.match(js, /\.pv-line \{[^}]*line-height: 1\.5; min-height: 3em;/);
  assert.match(js, /#pv-verse \{ flex-basis: 100%; min-height: 1\.4em; \}/);
});
