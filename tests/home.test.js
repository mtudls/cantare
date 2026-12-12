// Kolędowanie domowe (0.18.0, team/LEAD.md; owner 12 Dec): any member leads their own beside the shared one.
// Joining only through „Zaproś” (an invite leads to the kolędowanie domowe its owner is in); two-tap hand-over;
// „Poproś o prowadzenie” needs the leader's consent; ending returns everyone to the shared one. No codes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './helpers.js';
import { newHomeId, serializeHome } from '../server/home.js';

const KEY = 'home-key';
const H = { 'x-admin-key': KEY };
const send = (ws, m) => ws.send(JSON.stringify(m));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const joined = (ws) => ws.nextMsg((m) => m.type === 'session_joined');
const quiet = async (ws, pred, ms = 400) => {
  try {
    await ws.nextMsg(pred, ms);
    return false;
  } catch {
    return true;
  }
};

async function rootQr(srv) {
  const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
  const r = await srv.openWs();
  send(r, { type: 'auth_member', memberToken: g.rootMemberToken });
  const qr = (await r.nextMsg((m) => m.type === 'member_authed')).profile.qrToken;
  r.close();
  return qr;
}
/** A new member admitted through `qr`; resolves after its first session_joined (returned as .first). */
async function member(srv, qr, name) {
  const ws = await srv.openWs();
  send(ws, { type: 'claim_invite', token: qr, method: 'qr', name });
  const adm = await ws.nextMsg((m) => m.type === 'invite_admitted');
  const first = await joined(ws);
  return { ws, name, memberToken: adm.memberToken, id: adm.profile.id, qr: adm.profile.qrToken, first };
}
async function adminHomes(srv) {
  const r = await fetch(`${srv.base}/api/admin/home/end`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'none' }) });
  return (await r.json()).homes;
}

test('home: ids are internal and unguessable; the stored form holds member ids and song state only', () => {
  const id = newHomeId();
  assert.match(id, /^H[A-Za-z0-9_-]{10}$/);
  assert.notEqual(newHomeId(), id);
  const stored = serializeHome({ code: id, leaderMemberId: 'N-0002', members: new Set(['N-0002', 'N-0003']), state: { songId: 'x' }, seq: 3, createdAt: 1, lastActivity: 2, leaderWs: {}, followers: new Set(), askedAt: new Map() });
  assert.deepEqual(Object.keys(stored).sort(), ['code', 'createdAt', 'lastActivity', 'leaderMemberId', 'members', 'seq', 'state']);
  assert.doesNotMatch(JSON.stringify(stored), /name|ip|agent/i);
});

test('home: start, isolation from the shared kolędowanie, invites lead into it, leaving and ending return people', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const qr0 = await rootQr(srv);
    const ala = await member(srv, qr0, 'Ala');
    const ola = await member(srv, qr0, 'Ola');
    const jan = await member(srv, qr0, 'Jan');
    assert.equal(ala.first.home, undefined, 'a member starts in the shared kolędowanie');

    // Ala starts her own: conductor controls, active whatever the shared schedule says
    send(ala.ws, { type: 'home_start' });
    const s1 = await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    assert.equal(s1.role, 'conductor');
    assert.equal(s1.holder, 'you');
    assert.deepEqual(s1.home, { leaderName: 'Ala', leads: true });
    assert.equal(s1.schedule.startAt, null);
    assert.equal(s1.schedule.live, true);
    assert.equal(s1.participantCount, 1);
    assert.equal(JSON.stringify(s1).includes('"code"'), false, 'no code of any kind reaches a phone');

    // her action reaches nobody in the shared one
    send(ala.ws, { type: 'leader_action', action: 'select_song', songId: 'lulajze-jezuniu' });
    const st = await ala.ws.nextMsg((m) => m.type === 'state_sync');
    assert.equal(st.state.songId, 'lulajze-jezuniu');
    assert.equal(st.seq, 1);
    assert.ok(await quiet(ola.ws, (m) => m.type === 'state_sync'), 'the shared kolędowanie hears nothing');

    // Ola (an existing member) opens Ala's invite: she lands in Ala's kolędowanie domowe, as a singer
    send(ola.ws, { type: 'home_join_invite', token: ala.qr });
    const s2 = await ola.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    assert.equal(s2.role, 'singer');
    assert.equal(s2.holder, 'other');
    assert.deepEqual(s2.home, { leaderName: 'Ala', leads: false });
    assert.equal(s2.state.songId, 'lulajze-jezuniu');
    assert.equal(s2.playlist, undefined);
    assert.equal((await ola.ws.nextMsg((m) => m.type === 'home_joined')).leaderName, 'Ala');
    // her own invite, and an invite of someone in the same one: nothing happens
    send(ola.ws, { type: 'home_join_invite', token: ola.qr });
    send(ola.ws, { type: 'home_join_invite', token: ala.qr });
    assert.ok(await quiet(ola.ws, (m) => m.type === 'session_joined' || m.type === 'error'));

    // a participant's „Zaproś” invites into the same one: a newcomer through OLA's invite starts there
    const ewa = await member(srv, ola.qr, 'Ewa');
    assert.deepEqual(ewa.first.home, { leaderName: 'Ala', leads: false });
    assert.equal(ewa.first.state.songId, 'lulajze-jezuniu');
    // ...also through the HTTP join used on a slow network
    const r = await fetch(`${srv.base}/api/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invite: ala.qr, method: 'qr', name: 'Iza', memberToken: 'tok-iza-0123456789abcdef0123456789ab' }) });
    const jr = await r.json();
    if (r.status === 201) {
      const iza = await srv.openWs();
      send(iza, { type: 'auth_member', memberToken: jr.memberToken });
      assert.deepEqual((await joined(iza)).home, { leaderName: 'Ala', leads: false });
      iza.close();
    }

    // the shared kolędowanie is untouched by all of it, and its actions do not reach the home
    const live = await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json();
    assert.notEqual(live.state.songId, 'lulajze-jezuniu');
    send(ala.ws, { type: 'leader_action', action: 'play', beat: 0 });
    const playing = await ola.ws.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);
    assert.ok(playing.state.startedAtServerMs - playing.serverTime >= 3000, 'the same lead as the shared kolędowanie (3-2-1)');
    assert.ok(await quiet(jan.ws, (m) => m.type === 'state_sync'));

    // only the leader steers
    send(ola.ws, { type: 'leader_action', action: 'pause' });
    assert.equal((await ola.ws.nextMsg((m) => m.type === 'error')).code, 'NOT_LEADER');

    // /admin sees it: who leads, how many, which carol
    let list = await adminHomes(srv);
    assert.equal(list.length, 1);
    assert.equal(list[0].leaderName, 'Ala');
    assert.equal(list[0].playing, true);
    assert.ok(list[0].people >= 3);

    // Ola leaves by herself: back in the shared one; the home goes on
    send(ola.ws, { type: 'home_leave' });
    const back = await joined(ola.ws);
    assert.equal(back.home, undefined);
    assert.equal(back.role, 'singer');

    // the leader ends it: everyone in it gets one notice and the shared kolędowanie
    send(ala.ws, { type: 'home_end' });
    const ended = await ewa.ws.nextMsg((m) => m.type === 'home_ended');
    assert.deepEqual({ leaderName: ended.leaderName, why: ended.why, you: ended.you }, { leaderName: 'Ala', why: 'leader', you: false });
    assert.equal((await joined(ewa.ws)).home, undefined);
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'home_ended')).you, true);
    assert.equal((await joined(ala.ws)).home, undefined);
    list = await adminHomes(srv);
    assert.equal(list.length, 0);
    // an invite of someone who is in none is an ordinary invite again
    send(jan.ws, { type: 'home_join_invite', token: ala.qr });
    assert.ok(await quiet(jan.ws, (m) => m.type === 'session_joined' || m.type === 'error'));
  } finally {
    await srv.stop();
  }
});

test('home: hand-over to a person in it; „Poproś o prowadzenie” needs the leader\'s consent', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const qr0 = await rootQr(srv);
    const ala = await member(srv, qr0, 'Ala');
    const ola = await member(srv, qr0, 'Ola');
    const jan = await member(srv, qr0, 'Jan');
    send(ala.ws, { type: 'home_start' });
    await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    for (const p of [ola, jan]) {
      send(p.ws, { type: 'home_join_invite', token: ala.qr });
      await p.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    }
    send(ala.ws, { type: 'leader_action', action: 'select_song', songId: 'lulajze-jezuniu' });
    await ala.ws.nextMsg((m) => m.type === 'state_sync');

    // the leader's list for „Przekaż prowadzenie”: the people here, never herself; a singer gets no list
    send(ala.ws, { type: 'home_people' });
    const people = (await ala.ws.nextMsg((m) => m.type === 'home_people')).people;
    assert.deepEqual(people.map((p) => p.name).sort(), ['Jan', 'Ola']);
    send(ola.ws, { type: 'home_people' });
    assert.ok(await quiet(ola.ws, (m) => m.type === 'home_people'));

    // nobody takes the controls: a singer cannot give, cannot answer
    send(ola.ws, { type: 'home_give', memberId: ola.id });
    assert.equal((await ola.ws.nextMsg((m) => m.type === 'error')).code, 'NOT_LEADER');
    send(ola.ws, { type: 'home_answer', memberId: ola.id, yes: true });
    assert.ok(await quiet(ola.ws, (m) => m.type === 'session_joined'));

    // Ala gives the lead to Ola: the song state stays, everyone learns who leads
    send(ala.ws, { type: 'home_give', memberId: ola.id });
    const o = await ola.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    assert.deepEqual([o.role, o.holder, o.home.leaderName, o.home.leads], ['conductor', 'you', 'Ola', true]);
    assert.equal(o.state.songId, 'lulajze-jezuniu');
    assert.ok(Array.isArray(o.playlist));
    const a = await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    assert.deepEqual([a.role, a.holder, a.home.leaderName, a.home.leads], ['singer', 'other', 'Ola', false]);
    assert.equal((await jan.ws.nextMsg((m) => m.type === 'session_joined' && m.home)).home.leaderName, 'Ola');
    send(ala.ws, { type: 'leader_action', action: 'pause' });
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'error')).code, 'NOT_LEADER');
    send(ola.ws, { type: 'leader_action', action: 'set_tempo', tempoScale: 1.1 });
    assert.equal((await jan.ws.nextMsg((m) => m.type === 'state_sync' && m.state.tempoScale !== 1)).state.tempoScale, 1.1);

    // Jan asks; Ola sees who asks; „Nie teraz” changes nothing
    send(jan.ws, { type: 'home_ask' });
    await jan.ws.nextMsg((m) => m.type === 'home_ask_sent');
    const ask = await ola.ws.nextMsg((m) => m.type === 'home_asked');
    assert.deepEqual([ask.memberId, ask.name], [jan.id, 'Jan']);
    send(jan.ws, { type: 'home_ask' }); // a second tap does not nag the leader
    await jan.ws.nextMsg((m) => m.type === 'home_ask_sent');
    assert.ok(await quiet(ola.ws, (m) => m.type === 'home_asked'));
    send(ola.ws, { type: 'home_answer', memberId: jan.id, yes: false });
    await jan.ws.nextMsg((m) => m.type === 'home_ask_declined');
    assert.ok(await quiet(jan.ws, (m) => m.type === 'session_joined'));
    // an answer for someone who never asked is ignored
    send(ola.ws, { type: 'home_answer', memberId: ala.id, yes: true });
    assert.ok(await quiet(ala.ws, (m) => m.type === 'session_joined'));
  } finally {
    await srv.stop();
  }
});

test('home: consent gives the lead; shared-kolędowanie tools refuse a person who is in one; restart keeps it; abandoned ends', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, HOME_LEADER_AWAY_MS: '1500', HEARTBEAT_MS: '500', HOME_ASK_GAP_MS: '1' });
  try {
    const qr0 = await rootQr(srv);
    let ala = await member(srv, qr0, 'Ala');
    let ola = await member(srv, qr0, 'Ola');
    send(ala.ws, { type: 'home_start' });
    await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    send(ola.ws, { type: 'home_join_invite', token: ala.qr });
    await ola.ws.nextMsg((m) => m.type === 'session_joined' && m.home);

    send(ola.ws, { type: 'home_ask' });
    await ala.ws.nextMsg((m) => m.type === 'home_asked');
    send(ala.ws, { type: 'home_answer', memberId: ola.id, yes: true });
    assert.equal((await ola.ws.nextMsg((m) => m.type === 'session_joined' && m.home)).holder, 'you');
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home)).holder, 'other');

    // the admin's tree pick and a conducting code do not pull anyone out of a kolędowanie domowe
    const pick = await fetch(`${srv.base}/api/admin/assign-conductor`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId: ala.id }) });
    assert.equal(pick.status, 409);
    const pb = await pick.json();
    assert.equal(pb.error, 'IN_HOME');
    assert.match(pb.message, /Ala jest teraz w kolędowaniu domowym/);
    const ot = await (await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: H })).json();
    send(ala.ws, { type: 'handoff_claim', ticket: ot.ticket });
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'error')).code, 'IN_HOME');
    assert.equal((await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json()).holderConnected, false, 'nobody was made conductor');

    // a leader with people in it cannot walk into another one; they are told what to do first
    const jan = await member(srv, qr0, 'Jan');
    send(jan.ws, { type: 'home_start' });
    await jan.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    send(ola.ws, { type: 'home_join_invite', token: jan.qr });
    assert.equal((await ola.ws.nextMsg((m) => m.type === 'error')).code, 'HOME_LEADING');
    send(jan.ws, { type: 'home_end' });
    await jan.ws.nextMsg((m) => m.type === 'home_ended');

    // a deploy: the kolędowanie domowe, its leader, its people and its song survive
    send(ola.ws, { type: 'leader_action', action: 'select_song', songId: 'lulajze-jezuniu' });
    await ala.ws.nextMsg((m) => m.type === 'state_sync');
    await sleep(1300); // the debounced save
    const saved = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'home.json'), 'utf8'));
    assert.equal(saved.homes.length, 1);
    assert.doesNotMatch(JSON.stringify(saved), /Ala|Ola/, 'no names in the file');
    await srv.restart();
    const again = async (p) => {
      const ws = await srv.openWs();
      send(ws, { type: 'auth_member', memberToken: p.memberToken });
      return { ...p, ws, first: await joined(ws) };
    };
    ala = await again(ala);
    assert.deepEqual([ala.first.home.leaderName, ala.first.role, ala.first.state.songId], ['Ola', 'singer', 'lulajze-jezuniu']);
    assert.equal(ala.first.holder, 'none', 'the leader has not come back yet');

    // the leader stays away: after the limit everyone is back in the shared kolędowanie, with one notice
    const ended = await ala.ws.nextMsg((m) => m.type === 'home_ended', 8000);
    assert.equal(ended.why, 'away');
    assert.equal((await joined(ala.ws)).home, undefined);
    ola = await again(ola);
    assert.equal(ola.first.home, undefined, 'the former leader comes back to the shared one too');
    assert.equal((await adminHomes(srv)).length, 0);

    // the admin stops one
    send(ala.ws, { type: 'home_start' });
    await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    const code = (await adminHomes(srv))[0].code;
    const r = await fetch(`${srv.base}/api/admin/home/end`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    assert.equal((await r.json()).homes.length, 0);
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'home_ended')).why, 'admin');
    assert.equal((await fetch(`${srv.base}/api/admin/home/end`, { method: 'POST', body: '{}' })).status, 401);
  } finally {
    await srv.stop();
  }
});

test('home: the shared conductor can start one between carols and gets the shared seat back on return', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const qr0 = await rootQr(srv);
    const ala = await member(srv, qr0, 'Ala');
    const pick = await fetch(`${srv.base}/api/admin/assign-conductor`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId: ala.id }) });
    assert.equal(pick.status, 200);
    await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you' && m.ownerToken);
    await sleep(200);
    while (!(await quiet(ala.ws, (m) => m.type === 'baton' || m.type === 'session_joined', 100))); // drain the pick's messages
    // mid-carol: refused with the next step
    send(ala.ws, { type: 'leader_action', action: 'play', beat: 0 });
    await ala.ws.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);
    send(ala.ws, { type: 'home_start' });
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'error')).code, 'HOME_BUSY');
    send(ala.ws, { type: 'leader_action', action: 'pause' });
    await ala.ws.nextMsg((m) => m.type === 'state_sync' && !m.state.isPlaying);
    // between carols: allowed; the shared seat is empty meanwhile, nobody else is made conductor
    send(ala.ws, { type: 'home_start' });
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home)).holder, 'you');
    assert.ok(await quiet(ala.ws, (m) => m.type === 'baton'), 'no shared-kolędowanie baton message reaches the home');
    let live = await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json();
    assert.equal(live.holderConnected, false);
    send(ala.ws, { type: 'home_end' });
    await ala.ws.nextMsg((m) => m.type === 'home_ended');
    const back = await ala.ws.nextMsg((m) => m.type === 'session_joined' && !m.home);
    assert.deepEqual([back.role, back.holder], ['owner', 'you']);
    live = await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json();
    assert.equal(live.holderConnected, true);
  } finally {
    await srv.stop();
  }
});

// Review of 3932521 (neon 1, opus a): `leads` belongs to the person; only „Zakończ” (home_end) ends it; a declined
// request is gone.
test('home: the leader’s second device gets the leader’s sheet and cannot end it by leaving; a declined request cannot be accepted', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, HOME_ASK_GAP_MS: '1' });
  try {
    const qr0 = await rootQr(srv);
    const ala = await member(srv, qr0, 'Ala');
    send(ala.ws, { type: 'home_start' });
    assert.deepEqual((await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home)).home, { leaderName: 'Ala', leads: true });
    const ola = await member(srv, ala.qr, 'Ola');
    assert.deepEqual(ola.first.home, { leaderName: 'Ala', leads: false });

    // the same person on a second device (an iPhone: Safari beside the installed app)
    const ala2 = await srv.openWs();
    send(ala2, { type: 'auth_member', memberToken: ala.memberToken });
    const second = await ala2.nextMsg((m) => m.type === 'session_joined');
    assert.deepEqual(second.home, { leaderName: 'Ala', leads: true }, 'it is told its person leads');
    assert.deepEqual([second.role, second.holder], ['singer', 'other'], 'the controls stay on the first device');
    send(ala2, { type: 'home_ask' });
    assert.ok(await quiet(ala.ws, (m) => m.type === 'home_asked'), 'the leader does not ask themselves');
    send(ala2, { type: 'home_leave' }); // what the singer's one-tap „Wróć” sends
    assert.deepEqual((await ala2.nextMsg((m) => m.type === 'session_joined')).home, { leaderName: 'Ala', leads: true });
    assert.ok(await quiet(ola.ws, (m) => m.type === 'home_ended'), 'leaving from the leader’s device ends nothing');
    assert.equal((await adminHomes(srv)).length, 1);
    send(ola.ws, { type: 'home_end' });
    assert.ok(await quiet(ala.ws, (m) => m.type === 'home_ended'), 'a singer cannot end it');
    assert.deepEqual((await ola.ws.nextMsg((m) => m.type === 'session_joined')).home, { leaderName: 'Ala', leads: false }, 'she is shown where she is');

    // a declined request is closed: a later „Przekaż” for it does nothing
    send(ola.ws, { type: 'home_ask' });
    await ala.ws.nextMsg((m) => m.type === 'home_asked');
    send(ala.ws, { type: 'home_answer', memberId: ola.id, yes: false });
    await ola.ws.nextMsg((m) => m.type === 'home_ask_declined');
    send(ala.ws, { type: 'home_answer', memberId: ola.id, yes: true });
    assert.ok(await quiet(ola.ws, (m) => m.type === 'session_joined'), 'no hand-over from a declined request');
    assert.equal((await adminHomes(srv))[0].leaderName, 'Ala');
    // …and asking again right after „Nie teraz” within the gap is answered at once, without nagging the leader
    const srvGap = await startServer({ ADMIN_KEY: KEY });
    try {
      const q = await rootQr(srvGap);
      const a = await member(srvGap, q, 'Ala');
      send(a.ws, { type: 'home_start' });
      await a.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
      const o = await member(srvGap, a.qr, 'Ola');
      send(o.ws, { type: 'home_ask' });
      await a.ws.nextMsg((m) => m.type === 'home_asked');
      send(a.ws, { type: 'home_answer', memberId: o.id, yes: false });
      await o.ws.nextMsg((m) => m.type === 'home_ask_declined');
      send(o.ws, { type: 'home_ask' });
      await o.ws.nextMsg((m) => m.type === 'home_ask_declined');
      assert.ok(await quiet(a.ws, (m) => m.type === 'home_asked'));
    } finally {
      await srvGap.stop();
    }

    // the second device hands over (the same person's consent), then the new leader ends it with home_end
    send(ala2, { type: 'home_people' });
    assert.deepEqual((await ala2.nextMsg((m) => m.type === 'home_people')).people.map((x) => x.name), ['Ola']);
    send(ala2, { type: 'home_give', memberId: ola.id });
    assert.deepEqual((await ola.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you')).home, { leaderName: 'Ola', leads: true });
    assert.deepEqual((await ala2.nextMsg((m) => m.type === 'session_joined' && m.home && m.home.leaderName === 'Ola')).home, { leaderName: 'Ola', leads: false });
    send(ola.ws, { type: 'home_end' });
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'home_ended')).why, 'leader');
    assert.equal((await adminHomes(srv)).length, 0);
  } finally {
    await srv.stop();
  }
});

// Review of 3932521 (opus 1): „mid-carol” is a begun carol, not only a playing one.
test('home: the shared conductor is refused mid-carol in Dyrygent mode and when paused mid-song; the next carol frees them', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const qr0 = await rootQr(srv);
    const ala = await member(srv, qr0, 'Ala');
    const ola = await member(srv, qr0, 'Ola');
    const pick = await fetch(`${srv.base}/api/admin/assign-conductor`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId: ala.id }) });
    assert.equal(pick.status, 200);
    await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you' && m.ownerToken);
    await sleep(200);
    const live = async () => (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json();
    const refused = async (why) => {
      send(ala.ws, { type: 'home_start' });
      const e = await ala.ws.nextMsg((m) => m.type === 'error');
      assert.equal(e.code, 'HOME_BUSY', why);
      assert.match(e.message, /dokończ albo wybierz następną/);
      assert.equal((await live()).holderConnected, true, `${why}: the shared singers keep their conductor`);
      assert.ok(!(await adminHomes(srv)).some((h) => h.leaderName === 'Ala'), `${why}: no kolędowanie domowe was started`);
    };
    // Dyrygent at line 3: never „playing”
    send(ala.ws, { type: 'leader_action', action: 'conductor_step', lineIndex: 3, wordIndex: 1 });
    await ola.ws.nextMsg((m) => m.type === 'state_sync' && m.state.manualLineIndex === 3);
    assert.equal((await live()).state.isPlaying, false);
    await refused('Dyrygent mid-carol');
    // an invite into somebody's home is refused the same way
    send(ola.ws, { type: 'home_start' });
    await ola.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    send(ala.ws, { type: 'home_join_invite', token: ola.qr });
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'error')).code, 'HOME_BUSY');
    // „Z rytmem”, paused past the start
    send(ala.ws, { type: 'leader_action', action: 'select_song', songId: 'lulajze-jezuniu' });
    send(ala.ws, { type: 'leader_action', action: 'set_mode', mode: 'auto' });
    send(ala.ws, { type: 'leader_action', action: 'seek', beat: 12 });
    await sleep(300);
    let st = (await live()).state;
    assert.deepEqual([st.mode, st.isPlaying, st.startBeat], ['auto', false, 12]);
    await refused('paused mid-song');
    // the next carol, not begun: between carols
    send(ala.ws, { type: 'leader_action', action: 'select_song', songId: 'cicha-noc' });
    await sleep(300);
    st = (await live()).state;
    assert.deepEqual([st.isPlaying, st.startBeat, st.manualLineIndex, st.manualWordIndex], [false, 0, 0, -1]);
    send(ala.ws, { type: 'home_start' });
    assert.equal((await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home)).holder, 'you');
  } finally {
    await srv.stop();
  }
});

// Review of 3932521 (neon 2): in Orszak mode nothing but `use_cue` follows, so leaving or ending must say so itself.
test('home: out of a home while the shared kolędowanie is in Orszak mode — the phone is told, with the shared schedule', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, CANTARE_ENABLE_CUE: '1' });
  try {
    const qr0 = await rootQr(srv);
    const ala = await member(srv, qr0, 'Ala');
    send(ala.ws, { type: 'home_start' });
    const inHome = await ala.ws.nextMsg((m) => m.type === 'session_joined' && m.home);
    assert.equal(inHome.schedule.syncMode, 'ws');
    const ola = await member(srv, ala.qr, 'Ola');
    const jan = await member(srv, ala.qr, 'Jan');
    const sc = await fetch(`${srv.base}/api/admin/session`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ syncMode: 'cue', leadMs: 3500 }) });
    assert.equal(sc.status, 200);
    await sleep(200);
    // a singer leaves by herself
    send(ola.ws, { type: 'home_leave' });
    const out = await ola.ws.nextMsg((m) => m.type === 'home_out');
    assert.equal(out.schedule.syncMode, 'cue');
    await ola.ws.nextMsg((m) => m.type === 'use_cue');
    // the leader ends it: the other singer hears both
    send(ala.ws, { type: 'home_end' });
    await jan.ws.nextMsg((m) => m.type === 'home_ended');
    assert.equal((await jan.ws.nextMsg((m) => m.type === 'home_out')).schedule.syncMode, 'cue');
    await jan.ws.nextMsg((m) => m.type === 'use_cue');
    // and a new one cannot be started there: said in plain words
    send(jan.ws, { type: 'home_start' });
    assert.equal((await jan.ws.nextMsg((m) => m.type === 'error')).code, 'HOME_OFF');
  } finally {
    await srv.stop();
  }
});
