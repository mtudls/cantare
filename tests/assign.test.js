// Owner request 09:23: the admin sets the conductor from the tree inspector („Ustaw jako prowadzącego”), no QR.
// POST /api/admin/assign-conductor {memberId}: same revoke path as admin reclaim, then that online device owns it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const KEY = 'assign-key';
const H = { 'x-admin-key': KEY };
const send = (ws, m) => ws.send(JSON.stringify(m));
const assign = async (srv, memberId, headers = H) => {
  const r = await fetch(`${srv.base}/api/admin/assign-conductor`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ memberId }),
  });
  return { status: r.status, body: await r.json() };
};

async function member(srv, rootToken) {
  const r = await srv.openWs();
  send(r, { type: 'auth_member', memberToken: rootToken });
  const qr = (await r.nextMsg((m) => m.type === 'member_authed')).profile.qrToken;
  r.close();
  const ws = await srv.openWs();
  send(ws, { type: 'claim_invite', token: qr, method: 'qr', anonymous: true });
  const adm = await ws.nextMsg((m) => m.type === 'invite_admitted');
  await ws.nextMsg((m) => m.type === 'session_joined');
  return { ws, memberToken: adm.memberToken, id: adm.profile.id };
}

async function refused(ws) {
  send(ws, { type: 'leader_action', action: 'play', beat: -3 });
  const m = await ws.nextMsg((x) => x.type === 'error' || (x.type === 'state_sync' && x.state.isPlaying));
  return m.type === 'error';
}

test('tree-assign: online member becomes the conductor at once; offline/unknown/unauthorized refused', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
    const a = await member(srv, g.rootMemberToken);
    const epoch0 = (await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json()).epoch;

    const r = await assign(srv, a.id);
    assert.equal(r.status, 200);
    assert.equal(r.body.ownerMemberId, a.id);
    assert.equal(r.body.holderMemberId, a.id);
    assert.equal(r.body.holderConnected, true);
    assert.ok(r.body.epoch > epoch0, 'epoch bumped');
    const got = await a.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    assert.equal(got.holder, 'you');
    assert.equal(got.ownerCanReclaim, true);
    assert.equal(await refused(a.ws), false, 'the chosen phone conducts');

    assert.equal((await assign(srv, a.id, {})).status, 401);
    assert.equal((await assign(srv, 'N-9999')).status, 404);
    const b = await member(srv, g.rootMemberToken);
    b.ws.close();
    await new Promise((res) => setTimeout(res, 100));
    const off = await assign(srv, b.id);
    assert.equal(off.status, 409);
    assert.equal(off.body.error, 'OFFLINE');
    const still = await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json();
    assert.equal(still.ownerMemberId, a.id, 'a refused assign changes nothing');
    a.ws.close();
  } finally {
    await srv.stop();
  }
});

test('tree-assign: reassign revokes the previous owner and borrower; reconnects keep the right holder', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
    const a = await member(srv, g.rootMemberToken);
    const b = await member(srv, g.rootMemberToken);
    const c = await member(srv, g.rootMemberToken);

    // a owns (assigned), lends to c
    await assign(srv, a.id);
    const aOwn = await a.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    send(a.ws, { type: 'handoff_create' });
    const bt = await a.ws.nextMsg((m) => m.type === 'handoff_ticket');
    send(c.ws, { type: 'handoff_claim', ticket: bt.ticket });
    const lent = await c.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you');

    // admin picks b: a (owner) and c (borrower) both lose it
    const r = await assign(srv, b.id);
    assert.equal(r.status, 200);
    assert.equal(r.body.holderMemberId, b.id);
    const bOwn = await b.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    assert.equal(bOwn.holder, 'you');
    assert.notEqual(bOwn.ownerToken, aOwn.ownerToken);
    const aGone = await a.ws.nextMsg((m) => m.type === 'baton' && m.epoch >= r.body.epoch - 1 && m.holder !== 'you');
    assert.notEqual(aGone.holder, 'you');
    assert.equal(aGone.ownerCanReclaim, false);
    const cGone = await c.ws.nextMsg((m) => m.type === 'baton' && m.epoch >= r.body.epoch - 1 && m.holder !== 'you');
    assert.notEqual(cGone.holder, 'you');
    assert.ok(await refused(a.ws), 'ex-owner refused');
    assert.ok(await refused(c.ws), 'ex-borrower refused');
    assert.equal(await refused(b.ws), false, 'new owner conducts');

    // reconnects: b comes back as the conductor; a and c with their old credentials do not
    for (const x of [a, b, c]) x.ws.close();
    await new Promise((res) => setTimeout(res, 100));
    const b2 = await srv.openWs();
    send(b2, { type: 'auth_member', memberToken: b.memberToken, ownerToken: bOwn.ownerToken });
    const b2j = await b2.nextMsg((m) => m.type === 'session_joined');
    assert.equal(b2j.holder, 'you');
    const a2 = await srv.openWs();
    send(a2, { type: 'auth_member', memberToken: a.memberToken, ownerToken: aOwn.ownerToken });
    const a2j = await a2.nextMsg((m) => m.type === 'session_joined');
    assert.notEqual(a2j.holder, 'you');
    assert.equal(a2j.ownerCanReclaim, false);
    const c2 = await srv.openWs();
    send(c2, { type: 'auth_member', memberToken: c.memberToken, batonToken: lent.batonToken });
    assert.notEqual((await c2.nextMsg((m) => m.type === 'session_joined')).holder, 'you');
    const view = await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json();
    assert.equal(view.holderMemberId, b.id);

    // and after a server restart
    for (const x of [a2, b2, c2]) x.close();
    await srv.restart();
    const b3 = await srv.openWs();
    send(b3, { type: 'auth_member', memberToken: b.memberToken, ownerToken: bOwn.ownerToken });
    assert.equal((await b3.nextMsg((m) => m.type === 'session_joined')).holder, 'you');
    b3.close();
  } finally {
    await srv.stop();
  }
});
