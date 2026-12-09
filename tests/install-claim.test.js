// Hotfix 0.17.8 (owner on an iPhone: „Flow instalowania na Apple wygląda bardzo dziwnie… użytkownik nie powinien
// trafiać w jakąś pustkę”). An iPhone home-screen app has storage separate from Safari, so it used to open at the
// gate. Now Safari's address is the member's personal invite plus a one-time claim; the installed app opens it and
// becomes the SAME member, and Safari is not signed out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from './helpers.js';
import { DEFAULT_LABELS } from '../public/js/labels.js';

const KEY = 'install-key';
const H = { 'x-admin-key': KEY };
const send = (ws, m) => ws.send(JSON.stringify(m));
const post = async (srv, path, body) => {
  const r = await fetch(`${srv.base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

async function member(srv, rootToken) {
  const r = await srv.openWs();
  send(r, { type: 'auth_member', memberToken: rootToken });
  const qr = (await r.nextMsg((m) => m.type === 'member_authed')).profile.qrToken;
  r.close();
  const ws = await srv.openWs();
  send(ws, { type: 'claim_invite', token: qr, method: 'qr', name: 'Ola' });
  const adm = await ws.nextMsg((m) => m.type === 'invite_admitted');
  return { ws, memberToken: adm.memberToken, profile: adm.profile };
}
const authed = async (srv, memberToken) => {
  const ws = await srv.openWs();
  send(ws, { type: 'auth_member', memberToken });
  const m = await ws.nextMsg((x) => x.type === 'member_authed' || x.type === 'member_unauthed' || x.type === 'member_moved');
  ws.close();
  return m;
};

test('install claim: the installed app becomes the same member; Safari keeps working; single use; survives a Safari reload', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
    const ola = await member(srv, g.rootMemberToken);
    const nodes0 = (await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json()).graph.nodes.length;

    assert.equal((await post(srv, '/api/install-link', { memberToken: 'nope' })).status, 404);
    const a = await post(srv, '/api/install-link', { memberToken: ola.memberToken });
    assert.equal(a.status, 200);
    assert.match(a.body.token, /^[A-Za-z0-9_-]{16,64}$/);
    assert.ok(a.body.expiresAt - Date.now() > 6 * 24 * 3600e3, 'valid for days: installed at home, opened at the event');
    // a Safari reload asks again with the claim it has: the same one comes back (the home-screen address stays valid)
    const again = await post(srv, '/api/install-link', { memberToken: ola.memberToken, have: a.body.token });
    assert.equal(again.body.token, a.body.token);
    // another member cannot keep someone else's claim alive
    const other = await member(srv, g.rootMemberToken);
    assert.notEqual((await post(srv, '/api/install-link', { memberToken: other.memberToken, have: a.body.token })).body.token, a.body.token);

    // the installed app claims: same credential, same node, no new node
    const c = await post(srv, '/api/install-link/claim', { token: a.body.token });
    assert.equal(c.status, 200);
    assert.equal(c.body.memberToken, ola.memberToken, 'the same member credential');
    assert.equal(c.body.profile.id, ola.profile.id);
    assert.equal(c.body.profile.name, 'Ola');
    assert.equal((await authed(srv, c.body.memberToken)).type, 'member_authed', 'the installed app is signed in');
    assert.equal((await authed(srv, ola.memberToken)).type, 'member_authed', 'Safari is NOT signed out');
    assert.equal((await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json()).graph.nodes.length, nodes0 + 1, 'only the second test member was added');

    // single use, and garbage is refused calmly
    assert.equal((await post(srv, '/api/install-link/claim', { token: a.body.token })).status, 404);
    assert.equal((await post(srv, '/api/install-link/claim', { token: 'x' })).body.error, 'INSTALL_INVALID');
    // after it was used, Safari gets a fresh one
    const fresh = await post(srv, '/api/install-link', { memberToken: ola.memberToken, have: a.body.token });
    assert.notEqual(fresh.body.token, a.body.token);

    // a device move kills an unused claim (the account left that phone)
    const mv = await post(srv, '/api/transfer', { memberToken: ola.memberToken });
    await post(srv, '/api/transfer/claim', { token: mv.body.token });
    assert.equal((await post(srv, '/api/install-link/claim', { token: fresh.body.token })).status, 404);
    ola.ws.close();
    other.ws.close();
  } finally {
    await srv.stop();
  }
});

test('install claim: expires', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, INSTALL_TTL_MS: '120' });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
    const ola = await member(srv, g.rootMemberToken);
    const a = await post(srv, '/api/install-link', { memberToken: ola.memberToken });
    await new Promise((r) => setTimeout(r, 180));
    assert.equal((await post(srv, '/api/install-link/claim', { token: a.body.token })).status, 404);
    ola.ws.close();
  } finally {
    await srv.stop();
  }
});

test('manifest: starts the installed app at the claim address, and only at a well-formed one', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const m = async (q) => (await (await fetch(`${srv.base}/manifest.webmanifest${q}`)).json()).start_url;
    assert.equal(await m(''), '/');
    const ok = '/q/AbC_123-xyz?a=0123456789abcdefABCDEF_-';
    assert.equal(await m(`?s=${encodeURIComponent(ok)}`), ok);
    for (const bad of ['https://evil.example/', '//evil.example/q/x?a=0123456789abcdef', '/admin', '/q/x?a=short', '/q/x?a=0123456789abcdef&next=//evil', '/m/0123456789abcdef'])
      assert.equal(await m(`?s=${encodeURIComponent(bad)}`), '/', bad);
  } finally {
    await srv.stop();
  }
});

test('no voids: personal address, claim only in an iPhone browser tab, calm fallbacks, gate says how to join', async () => {
  const app = await readFile(new URL('../public/js/app.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(app, /const wantsInstallClaim = \(\) => isIos\(\) && !isStandalone\(\);/);
  const addr = /function personalAddress\(\) \{[\s\S]*?\n\}/.exec(app)[0];
  assert.match(addr, /if \(!q\) return '\/';/);
  assert.match(addr, /return claim \? `\/q\/\$\{q\}\?a=\$\{claim\}` : `\/q\/\$\{q\}`;/);
  assert.match(app, /if \(!memberProfile \|\| pendingInviteToken \|\| pendingHandoffTicket \|\| joinPending\) return;/, 'never replaces an address that is still needed');
  // the claim is used only by a standalone app without an account; anyone else gets the invite
  assert.match(app, /if \(inviteMatch && claim && \/\^\[A-Za-z0-9_-\]\{16,64\}\$\/\.test\(claim\) && !sync\.memberToken && isStandalone\(\)\) \{\s*claimInstall\(claim, \(\) => startInvite\(inviteMatch\)\);/);
  const fn = /async function claimInstall[\s\S]*?\n\}/.exec(app)[0];
  assert.match(fn, /showToast\(t\('install\.claimFailed'\)\);\s*fallback\(\);/, 'a dead claim leads to the name gate, not a dead end');
  assert.doesNotMatch(fn, /forgetIdentity|ownerToken|batonToken/, 'nobody is signed out; conducting stays where it is');
  // „Podziel się” hands the personal link to the phone
  assert.match(app, /navigator\.share\(\{ title: t\('brand\.name'\), url: shareLink\.textContent \}\)/);
  // texts
  assert.match(DEFAULT_LABELS['gate.locked.hint'], /Poproś kogoś z grupy.*„Podziel się”/);
  assert.match(DEFAULT_LABELS['gate.locked.ios'], /Safari.*Do ekranu początkowego/);
  assert.match(DEFAULT_LABELS['install.ios.b'], /Aplikacja otworzy się z Twoim kontem/);
  assert.match(html, /id="gate-locked-ios" hidden/);
  for (const v of Object.values(DEFAULT_LABELS)) assert.ok(!/pokój/i.test(v), v);
});
