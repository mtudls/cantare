// Playlist (team/PLAYLIST.md): an ordered, unique list of carols for the kolędowanie, edited in /admin, shown first
// in the conductor's songbook. Versioned edits; kept across restarts; never sent to singers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { normalizePlaylist, editPlaylist, appendToPlaylist, PLAYLIST_MAX } from '../server/playlist.js';
import { nextOnPlaylist } from '../public/js/playhead.js';

const KEY = 'playlist-key';
const H = { 'x-admin-key': KEY, 'Content-Type': 'application/json' };
const send = (ws, m) => ws.send(JSON.stringify(m));
const api = async (srv, path, body, headers = H) => {
  const r = await fetch(`${srv.base}${path}`, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const ids = (view) => view.items.map((x) => x.id);

async function member(srv, rootToken) {
  const r = await srv.openWs();
  send(r, { type: 'auth_member', memberToken: rootToken });
  const qr = (await r.nextMsg((m) => m.type === 'member_authed')).profile.qrToken;
  r.close();
  const ws = await srv.openWs();
  send(ws, { type: 'claim_invite', token: qr, method: 'qr', anonymous: true });
  const adm = await ws.nextMsg((m) => m.type === 'invite_admitted');
  const joined = await ws.nextMsg((m) => m.type === 'session_joined');
  return { ws, id: adm.profile.id, joined };
}

test('playlist rules: unique, capped, versioned; a carol that is gone may stay but not be added', () => {
  const known = (id) => ['a', 'b', 'c'].includes(id);
  assert.deepEqual(normalizePlaylist(undefined), { rev: 0, items: [] });
  assert.deepEqual(normalizePlaylist({ rev: 3, items: ['a', 'a', '', 5, 'b'] }), { rev: 3, items: ['a', 'b'] });
  const cur = { rev: 2, items: ['a', 'gone'] };
  assert.equal(editPlaylist(cur, { rev: 1, items: ['a'] }, known).status, 409, 'stale revision');
  assert.equal(editPlaylist(cur, { rev: 2, items: ['a', 'a'] }, known).error, 'DUPLICATE');
  assert.equal(editPlaylist(cur, { rev: 2, items: ['a', 'zzz'] }, known).error, 'UNKNOWN_CAROL');
  assert.equal(editPlaylist(cur, { rev: 2, items: 'a' }, known).status, 400);
  assert.equal(editPlaylist(cur, { rev: 2, items: Array.from({ length: PLAYLIST_MAX + 1 }, (_, i) => `x${i}`) }, known).error, 'TOO_MANY');
  assert.deepEqual(editPlaylist(cur, { rev: 2, items: ['gone', 'b', 'a'] }, known), { status: 200, playlist: { rev: 3, items: ['gone', 'b', 'a'] } });
  assert.equal(appendToPlaylist(cur, 'a', known).already, true);
  assert.equal(appendToPlaylist(cur, 'a', known).playlist, cur, 'unchanged');
  assert.deepEqual(appendToPlaylist(cur, 'c', known).playlist, { rev: 3, items: ['a', 'gone', 'c'] });
  assert.equal(appendToPlaylist(cur, 'zzz', known).error, 'UNKNOWN_CAROL');
});

test('„następna”: after the current carol; the first when the current is not on the list; none after the last', () => {
  const list = ['a', 'b', 'c'];
  assert.equal(nextOnPlaylist(list, 'a'), 'b');
  assert.equal(nextOnPlaylist(list, 'b'), 'c');
  assert.equal(nextOnPlaylist(list, 'c'), null, 'none after the last');
  assert.equal(nextOnPlaylist(list, 'zzz'), 'a', 'current not on the list');
  assert.equal(nextOnPlaylist(list, null), 'a');
  assert.equal(nextOnPlaylist([], 'a'), null);
});

test('playlist over HTTP and sockets: auth, order, 409, restart, hidden carol, conductor only', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    assert.equal((await api(srv, '/api/admin/playlist', undefined, {})).status, 401);
    assert.equal((await api(srv, '/api/admin/playlist', { rev: 0, items: [] }, { 'Content-Type': 'application/json' })).status, 401);
    const carols = (await api(srv, '/api/admin/carols')).body.carols;
    const pick = carols.filter((c) => c.source === 'seed' && !c.hidden).slice(0, 3).map((c) => c.id);
    const timed = carols.find((c) => c.source === 'timed').id;
    const [a, b, c] = pick;

    const g = (await api(srv, '/api/admin/graph')).body;
    const singer = await member(srv, g.rootMemberToken);
    const cond = await member(srv, g.rootMemberToken);
    assert.equal(singer.joined.playlist, undefined, 'a singer gets no playlist');
    await api(srv, '/api/admin/assign-conductor', { memberId: cond.id });
    const asHolder = await cond.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you');
    assert.deepEqual(asHolder.playlist, [], 'the holder gets it with session_joined');
    const admin = await srv.openWs();
    send(admin, { type: 'admin_subscribe', adminKey: KEY });
    assert.deepEqual((await admin.nextMsg((m) => m.type === 'admin_playlist')).items, []);

    // add, reorder
    let r = await api(srv, '/api/admin/playlist', { rev: 0, items: [a, b, timed] });
    assert.equal(r.status, 200);
    assert.equal(r.body.rev, 1);
    assert.deepEqual(ids(r.body), [a, b, timed]);
    assert.ok(r.body.items.every((x) => x.available && x.title && x.title !== x.id), 'rows carry titles');
    assert.deepEqual((await cond.ws.nextMsg((m) => m.type === 'playlist')).items, [a, b, timed], 'conductor hears it');
    assert.deepEqual(ids(await admin.nextMsg((m) => m.type === 'admin_playlist' && m.rev === 1)), [a, b, timed], 'the other admin device hears it');
    r = await api(srv, '/api/admin/playlist', { rev: 1, items: [timed, a, b] });
    assert.deepEqual(ids(r.body), [timed, a, b]);

    // a second device with an old revision: refused, gets the current list
    const stale = await api(srv, '/api/admin/playlist', { rev: 1, items: [a] });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, 'PLAYLIST_CHANGED');
    assert.deepEqual(ids(stale.body), [timed, a, b]);
    assert.equal(stale.body.rev, 2);

    // „+ do playlisty”
    const add = await api(srv, '/api/admin/playlist/add', { id: c });
    assert.deepEqual(ids(add.body), [timed, a, b, c]);
    const again = await api(srv, '/api/admin/playlist/add', { id: c });
    assert.equal(again.body.already, true);
    assert.equal(again.body.rev, add.body.rev, 'no new revision for a carol already on the list');
    assert.equal((await api(srv, '/api/admin/playlist/add', { id: 'no-such-carol' })).status, 400);

    // a hidden carol keeps its place in the store, greyed for the admin, absent for the conductor
    await fetch(`${srv.base}/api/admin/carols/${encodeURIComponent(a)}`, { method: 'DELETE', headers: H });
    const hiddenView = (await api(srv, '/api/admin/playlist')).body;
    assert.deepEqual(ids(hiddenView), [timed, a, b, c]);
    assert.equal(hiddenView.items[1].available, false);
    assert.deepEqual((await cond.ws.nextMsg((m) => m.type === 'playlist' && !m.items.includes(a))).items, [timed, b, c]);
    // it can be removed or moved while hidden, and it comes back in place when restored
    await fetch(`${srv.base}/api/admin/carols/${encodeURIComponent(a)}/restore`, { method: 'POST', headers: H });
    assert.deepEqual((await cond.ws.nextMsg((m) => m.type === 'playlist' && m.items.length === 4 && m.items[1] === a)).items, [timed, a, b, c], 'back in its place');

    // nothing about the playlist reaches singers or the public config
    const cfg = await (await fetch(`${srv.base}/api/config`)).text();
    assert.ok(!cfg.includes('playlist'), '/api/config carries no playlist');
    await assert.rejects(singer.ws.nextMsg((m) => m.type === 'playlist' || m.playlist !== undefined, 300), /timeout/, 'no playlist to a singer');

    // restart: order and revision survive
    const before = (await api(srv, '/api/admin/playlist')).body;
    await new Promise((res) => setTimeout(res, 300));
    await srv.restart();
    const after = (await api(srv, '/api/admin/playlist')).body;
    assert.deepEqual(ids(after), ids(before));
    assert.equal(after.rev, before.rev);
  } finally {
    await srv.stop();
  }
});
