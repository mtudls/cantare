// ADMIN 0.17.5 „Przejmij prowadzenie” (team/ADMIN-0175.md §1): POST /api/admin/takeover mints a one-time ticket bound
// to the epoch; the admin's device claims it on its own socket (/c/<ticket>). Revoke at claim, first claim wins,
// state untouched (mid-song), a reload keeps the admin device as holder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const KEY = 'takeover-key';
const H = { 'x-admin-key': KEY };
const send = (ws, m) => ws.send(JSON.stringify(m));
const api = async (srv, path, method = 'GET', headers = H) => {
  const r = await fetch(`${srv.base}${path}`, { method, headers });
  return { status: r.status, body: await r.json() };
};
const takeover = (srv, headers = H) => api(srv, '/api/admin/takeover', 'POST', headers);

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

function conducts(ws) {
  // A refused action answers with an error; an accepted one only broadcasts. Listens directly: a timed-out
  // nextMsg waiter in helpers.js stays registered and would swallow a later error.
  return new Promise((resolve) => {
    const onMsg = (ev) => {
      if (ev.data.startsWith('{') && JSON.parse(ev.data).type === 'error') done(false);
    };
    const done = (v) => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMsg);
      resolve(v);
    };
    const timer = setTimeout(() => done(true), 400);
    ws.addEventListener('message', onMsg);
    send(ws, { type: 'leader_action', action: 'set_mode', mode: 'auto' }); // leaves the anchor alone
  });
}

async function setup() {
  const srv = await startServer({ ADMIN_KEY: KEY });
  const g = (await api(srv, '/api/admin/graph')).body;
  const old = await member(srv, g.rootMemberToken);
  const singer = await member(srv, g.rootMemberToken);
  const admin = await member(srv, g.rootMemberToken); // the admin's phone/laptop, already a member
  const r = await fetch(`${srv.base}/api/admin/assign-conductor`, {
    method: 'POST',
    headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ memberId: old.id }),
  });
  assert.equal(r.status, 200);
  const owned = await old.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
  return { srv, g, old, singer, admin, oldOwnerToken: owned.ownerToken };
}

test('takeover mid-song: revoked at claim, state untouched, old holder loses it for good', async () => {
  const { srv, g, old, singer, admin, oldOwnerToken } = await setup();
  try {
    send(old.ws, { type: 'leader_action', action: 'play', beat: -3 });
    const playing = (await singer.ws.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying)).state;

    assert.equal((await takeover(srv, {})).status, 401);
    const t = await takeover(srv);
    assert.equal(t.status, 200);
    assert.match(t.body.path, /^\/c\/[A-Za-z0-9_-]+$/);
    assert.equal(t.body.rootMemberToken, g.rootMemberToken, 'root token in the authed response body, not in the path');
    assert.ok(!t.body.path.includes(g.rootMemberToken));
    // the tap alone changes nothing: the old conductor still conducts
    assert.equal(await conducts(old.ws), true, 'no revoke at tap');

    const epoch0 = (await api(srv, '/api/admin/session')).body.epoch;
    send(admin.ws, { type: 'handoff_claim', ticket: t.body.ticket });
    const got = await admin.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    assert.equal(got.holder, 'you');
    const s = (await api(srv, '/api/admin/session')).body;
    assert.equal(s.holderMemberId, admin.id);
    assert.equal(s.ownerMemberId, admin.id);
    assert.equal(s.holderName, 'Anonim', '„Teraz prowadzi: …” gets the member name');
    assert.ok(s.epoch > epoch0, 'epoch bumped');
    // mid-song: the song goes on from the same anchor (no restart, no new countdown)
    for (const k of ['isPlaying', 'songId', 'startBeat', 'startedAtServerMs', 'bpm', 'tempoScale']) assert.equal(s.state[k], playing[k], k);

    assert.equal(await conducts(old.ws), false, 'old holder revoked');
    assert.equal(await conducts(admin.ws), true, 'admin device conducts');
    // the old device cannot sit back down with its old owner token
    old.ws.close();
    const back = await srv.openWs();
    send(back, { type: 'auth_member', memberToken: old.memberToken, ownerToken: oldOwnerToken });
    const j = await back.nextMsg((m) => m.type === 'session_joined');
    assert.notEqual(j.holder, 'you');
    assert.equal((await api(srv, '/api/admin/session')).body.holderMemberId, admin.id);
    for (const w of [back, singer.ws, admin.ws]) w.close();
  } finally {
    await srv.stop();
  }
});

test('takeover: first claim wins between two admin devices; a used ticket and a repeat claim are harmless', async () => {
  const { srv, g, old, singer, admin } = await setup();
  try {
    const laptop = await member(srv, g.rootMemberToken);
    const tPhone = (await takeover(srv)).body.ticket;
    const tLaptop = (await takeover(srv)).body.ticket;
    send(admin.ws, { type: 'handoff_claim', ticket: tPhone });
    await admin.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    send(laptop.ws, { type: 'handoff_claim', ticket: tLaptop });
    const lost = await laptop.ws.nextMsg((m) => m.type === 'error');
    assert.equal(lost.code, 'TAKEOVER_STALE');
    assert.equal((await api(srv, '/api/admin/session')).body.holderMemberId, admin.id, 'first claim kept');
    assert.equal(await conducts(laptop.ws), false);

    // single use
    send(laptop.ws, { type: 'handoff_claim', ticket: tPhone });
    assert.ok(await laptop.ws.nextMsg((m) => m.type === 'error' && m.code === 'HANDOFF_INVALID'));

    // the holder taps again: no revoke, no epoch change, just the conductor screen
    const e1 = (await api(srv, '/api/admin/session')).body.epoch;
    send(admin.ws, { type: 'handoff_claim', ticket: (await takeover(srv)).body.ticket });
    await admin.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you');
    assert.equal((await api(srv, '/api/admin/session')).body.epoch, e1, 'repeat claim is a no-op');
    assert.equal(await conducts(admin.ws), true);
    for (const w of [old.ws, singer.ws, admin.ws, laptop.ws]) w.close();
  } finally {
    await srv.stop();
  }
});

test('takeover: a reload keeps the admin device as holder', async () => {
  const { srv, old, singer, admin } = await setup();
  try {
    send(admin.ws, { type: 'handoff_claim', ticket: (await takeover(srv)).body.ticket });
    const { ownerToken } = await admin.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    admin.ws.close();
    let gone = false;
    for (let i = 0; i < 40 && !gone; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
      gone = !(await api(srv, '/api/admin/session')).body.holderConnected;
    }
    assert.ok(gone, 'holder seen offline');
    const again = await srv.openWs();
    send(again, { type: 'auth_member', memberToken: admin.memberToken, ownerToken });
    const j = await again.nextMsg((m) => m.type === 'session_joined');
    assert.equal(j.holder, 'you');
    const s = (await api(srv, '/api/admin/session')).body;
    assert.equal(s.holderConnected, true);
    assert.equal(s.holderMemberId, admin.id);
    assert.equal(await conducts(again), true);
    assert.equal(await conducts(old.ws), false);
    for (const w of [old.ws, singer.ws, again]) w.close();
  } finally {
    await srv.stop();
  }
});
