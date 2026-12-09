// Repro (fable, gate): after the owner phone reconnects (reload, screen off/on, network blip),
// its leader_action messages are silently ignored. Run: node team/repro-owner-reconnect.mjs
// Expected after the fix: every line prints OK and the exit code is 0.
import { startServer } from '../tests/helpers.js';

const srv = await startServer({ ADMIN_KEY: 'repro-key' });
let failed = 0;
const check = (name, ok) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`);
  if (!ok) failed += 1;
};
const playWorks = async (ws) => {
  ws.send(JSON.stringify({ type: 'leader_action', action: 'play', beat: -3 }));
  try {
    await ws.nextMsg((m) => (m.type === 'state_sync' && m.state.isPlaying) || m.type === 'error');
    return true;
  } catch {
    return false; // no answer at all: the action was dropped
  }
};
try {
  const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-key': 'repro-key' } })).json();
  const t = await (await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: { 'x-admin-key': 'repro-key' } })).json();

  const a = await srv.openWs();
  a.send(JSON.stringify({ type: 'auth_member', memberToken: g.rootMemberToken }));
  await a.nextMsg((m) => m.type === 'session_joined');
  a.send(JSON.stringify({ type: 'handoff_claim', ticket: t.ticket }));
  const owned = await a.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
  check('first connection: owner holds the baton', owned.role === 'owner' && owned.holder === 'you');
  check('first connection: play is accepted', await playWorks(a));
  a.send(JSON.stringify({ type: 'leader_action', action: 'pause' }));
  await a.nextMsg((m) => m.type === 'state_sync' && !m.state.isPlaying);
  a.close();
  await new Promise((r) => setTimeout(r, 300));

  // the same phone comes back: reload, screen on, or a network blip
  const b = await srv.openWs();
  b.send(JSON.stringify({ type: 'auth_member', memberToken: g.rootMemberToken, ownerToken: owned.ownerToken }));
  const back = await b.nextMsg((m) => m.type === 'session_joined');
  check('after reconnect: server says owner holds the baton', back.role === 'owner' && back.holder === 'you');
  check('after reconnect: play is accepted', await playWorks(b));

  // and a singer connected meanwhile receives it
  const s = await srv.openWs();
  s.send(JSON.stringify({ type: 'claim_invite', token: (await (async () => {
    const r = await srv.openWs();
    r.send(JSON.stringify({ type: 'auth_member', memberToken: g.rootMemberToken }));
    const p = (await r.nextMsg((m) => m.type === 'member_authed')).profile;
    r.close();
    return p.qrToken;
  })()), method: 'qr', anonymous: true }));
  const sj = await s.nextMsg((m) => m.type === 'session_joined');
  check('singer sees the song playing after the owner reconnected', sj.state.isPlaying === true);
  b.close();
  s.close();
} finally {
  await srv.stop();
}
process.exit(failed ? 1 : 0);
