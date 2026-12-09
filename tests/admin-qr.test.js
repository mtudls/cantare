// Admin phone QR handoff tests (owner request 12:58): single use, expiry, replacement invalidation, phone login.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, json } from './helpers.js';
import * as adminAuth from '../server/admin-auth.js';
import { DEFAULT_LABELS } from '../public/js/labels.js';

const PIN = '739104';

test('AQ1 unit: single use, 10-min expiry, and new token invalidates the previous one', () => {
  const prevPin = process.env.ADMIN_PIN;
  const prevKey = process.env.ADMIN_KEY;
  process.env.ADMIN_PIN = PIN;
  delete process.env.ADMIN_KEY;
  adminAuth._resetLockForTests();
  try {
    const t0 = 1_700_000_000_000;
    const m1 = adminAuth.mintHandoff(t0);
    assert.equal(m1.status, 200);
    assert.equal(m1.body.expiresAt, t0 + 10 * 60 * 1000);
    assert.equal(m1.body.path, `/admin#k=${m1.body.code}`, 'the code travels in the fragment, which is never sent to a server');
    assert(!m1.body.path.includes(PIN), 'PIN must never appear in the URL');

    // New token invalidates the previous one
    const m2 = adminAuth.mintHandoff(t0 + 1000);
    assert.equal(m2.status, 200);
    assert.notEqual(m2.body.code, m1.body.code);
    assert.equal(adminAuth.consumeHandoff(m1.body.code, t0 + 2000).status, 401);

    // Single use: first claim yields valid HMAC token, second claim fails
    const c2 = adminAuth.consumeHandoff(m2.body.code, t0 + 2000);
    assert.equal(c2.status, 200);
    assert.equal(adminAuth.verifyToken(c2.body.token, t0 + 2000), true);
    assert(!m2.body.path.includes(c2.body.token), 'long-lived HMAC token must never appear in the URL');
    assert.equal(adminAuth.consumeHandoff(m2.body.code, t0 + 2001).status, 401);

    // Closing the sheet kills its code; a stale sheet kills nothing
    const m4 = adminAuth.mintHandoff(t0);
    const m5 = adminAuth.mintHandoff(t0);
    assert.equal(adminAuth.cancelHandoff(m4.body.code), false, 'an old sheet cannot kill the newer code');
    assert.equal(adminAuth.cancelHandoff(''), false);
    assert.equal(adminAuth.cancelHandoff(m5.body.code), true);
    assert.equal(adminAuth.consumeHandoff(m5.body.code, t0 + 1).status, 401, 'cancelled code is dead');

    // Expiry: at exactly +10 min the token is expired
    const m3 = adminAuth.mintHandoff(t0);
    const expired = adminAuth.consumeHandoff(m3.body.code, t0 + 10 * 60 * 1000);
    assert.equal(expired.status, 401);
    assert.equal(expired.body.error, 'HANDOFF_EXPIRED');
  } finally {
    adminAuth._resetLockForTests();
    if (prevPin === undefined) delete process.env.ADMIN_PIN;
    else process.env.ADMIN_PIN = prevPin;
    if (prevKey === undefined) delete process.env.ADMIN_KEY;
    else process.env.ADMIN_KEY = prevKey;
  }
});

test('AQ1 HTTP+WS: mint requires auth, new mint kills old, single-use claim logs phone in while laptop stays logged in', async () => {
  const srv = await startServer({ ADMIN_PIN: PIN, ENV_FILE: '/nonexistent' });
  try {
    // Unauthenticated mint refused
    const unauth = await fetch(`${srv.base}/api/admin/handoff`, { method: 'POST' });
    assert.equal(unauth.status, 401);

    // Laptop logs in with PIN
    const loginRes = await fetch(`${srv.base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: PIN }),
    });
    assert.equal(loginRes.status, 200);
    const laptop = await json(loginRes);
    const laptopHeaders = { 'x-admin-token': laptop.token };

    // First mint, then second mint -> first is invalidated
    const h1 = await json(await fetch(`${srv.base}/api/admin/handoff`, { method: 'POST', headers: laptopHeaders }));
    const h2 = await json(await fetch(`${srv.base}/api/admin/handoff`, { method: 'POST', headers: laptopHeaders }));
    assert.equal(h1.ok, true);
    assert.equal(h2.ok, true);
    assert.notEqual(h1.code, h2.code);
    assert(!h2.path.includes(PIN));
    assert(!h2.path.includes(laptop.token));

    const laptopWs = await srv.openWs();
    laptopWs.sendJson({ type: 'admin_subscribe', adminToken: laptop.token });
    await laptopWs.nextMsg((m) => m.type === 'admin_graph_update');

    const stale = await fetch(`${srv.base}/api/admin/handoff/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: h1.code }),
    });
    assert.equal(stale.status, 401);

    // Phone claims h2 -> receives fresh HMAC admin token
    const claimRes = await fetch(`${srv.base}/api/admin/handoff/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: h2.code }),
    });
    assert.equal(claimRes.status, 200);
    assert.equal(claimRes.headers.get('cache-control'), 'no-store');
    const phone = await json(claimRes);
    assert.equal(phone.ok, true);
    assert.ok(phone.token);

    // Single use: replay of h2 fails
    const replay = await fetch(`${srv.base}/api/admin/handoff/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: h2.code }),
    });
    assert.equal(replay.status, 401);

    // The laptop's admin socket hears it (its sheet closes itself)
    await laptopWs.nextMsg((m) => m.type === 'admin_phone_logged_in');
    laptopWs.close();

    // Phone is logged in (HTTP + WS admin_subscribe both work)
    const phoneGraph = await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-token': phone.token } });
    assert.equal(phoneGraph.status, 200);
    const phoneWs = await srv.openWs();
    phoneWs.sendJson({ type: 'admin_subscribe', adminToken: phone.token });
    const update = await phoneWs.nextMsg((m) => m.type === 'admin_graph_update');
    assert.ok(update.graph);
    phoneWs.close();

    // Closing the sheet (cancel) needs admin auth and kills the code
    const h3 = await json(await fetch(`${srv.base}/api/admin/handoff`, { method: 'POST', headers: laptopHeaders }));
    const cancelBody = { method: 'POST', body: JSON.stringify({ code: h3.code }) };
    assert.equal((await fetch(`${srv.base}/api/admin/handoff/cancel`, { ...cancelBody, headers: { 'Content-Type': 'application/json' } })).status, 401);
    const cancelled = await json(await fetch(`${srv.base}/api/admin/handoff/cancel`, { ...cancelBody, headers: { ...laptopHeaders, 'Content-Type': 'application/json' } }));
    assert.equal(cancelled.cancelled, true);
    const afterClose = await fetch(`${srv.base}/api/admin/handoff/claim`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: h3.code }) });
    assert.equal(afterClose.status, 401, 'a closed sheet leaves no live code');

    // Nothing the server printed or stored contains a one-time code or an admin token
    const printed =
      srv.logs() +
      fs.readdirSync(srv.dataDir, { recursive: true })
        .map((f) => { try { return fs.readFileSync(`${srv.dataDir}/${f}`, 'utf8'); } catch { return ''; } })
        .join('');
    assert.ok(printed.includes('listening'), 'server output captured');
    for (const secret of [h1.code, h2.code, h3.code, phone.token, laptop.token]) assert(!printed.includes(secret), 'secret in server output');

    // Laptop stays logged in
    const laptopGraph = await fetch(`${srv.base}/api/admin/graph`, { headers: laptopHeaders });
    assert.equal(laptopGraph.status, 200);
  } finally {
    await srv.stop();
  }
});

test('AQ1 HTTP expiry: token rejected after TTL elapses', async () => {
  const srv = await startServer({ ADMIN_PIN: PIN, ADMIN_HANDOFF_TTL_MS: '120', ENV_FILE: '/nonexistent' });
  try {
    const laptop = await json(
      await fetch(`${srv.base}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: PIN }),
      })
    );
    const h = await json(
      await fetch(`${srv.base}/api/admin/handoff`, { method: 'POST', headers: { 'x-admin-token': laptop.token } })
    );
    assert.equal(h.ok, true);
    await new Promise((r) => setTimeout(r, 160));
    const claim = await fetch(`${srv.base}/api/admin/handoff/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: h.code }),
    });
    assert.equal(claim.status, 401);
    const body = await json(claim);
    assert.equal(body.error, 'HANDOFF_EXPIRED');
  } finally {
    await srv.stop();
  }
});

test('AQ2 UI: editable label admin.phone, dialog shows only QR + link (no extra buttons), URL stripped on claim', () => {
  assert.equal(DEFAULT_LABELS['admin.phone'], 'Przejdź na telefon');
  const html = fs.readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../public/js/admin.js', import.meta.url), 'utf8');
  assert.match(html, /id="btn-admin-phone"/);
  const modalMatch = /<div id="phone-modal"[\s\S]*?<\/div>\s*<\/div>/.exec(html);
  assert.ok(modalMatch, 'phone-modal present');
  assert(!/<button\b/.test(modalMatch[0]), 'phone modal must have no buttons inside (only QR and link)');
  assert.match(modalMatch[0], /id="phone-qr"/);
  assert.match(modalMatch[0], /id="phone-modal-link"/);
  assert.match(js, /t\('admin\.phone'\)/);
  // fragment, stripped before the claim; never a query parameter
  const strip = js.indexOf("history.replaceState(null, '', window.location.pathname + window.location.search)");
  assert.ok(strip > 0 && strip < js.indexOf('claimAdminHandoff(initialHandoffCode)'), 'the code leaves the address bar before the claim');
  assert.match(js, /\/\^#k=/);
  assert.doesNotMatch(js, /searchParams\.get\('t'\)/);
  // closing kills the code; the sheet closes itself when the phone logs in
  assert.match(js, /function closeAdminPhoneQr\(\)[\s\S]*?cancelPhoneCode\(phoneCode\)/);
  assert.match(js, /admin_phone_logged_in[\s\S]*?onPhoneLoggedIn\(\)/);
  assert.equal(DEFAULT_LABELS['admin.phone.done'], 'Telefon zalogowany');
  for (const k of ['title', 'hint', 'left', 'expired', 'invalid', 'offline']) assert.ok(DEFAULT_LABELS[`admin.phone.${k}`], k);
  assert.match(html, /@media \(max-width: 699px\) \{ #btn-admin-phone \{ display: none; \} \}/, 'not shown on a phone');
  assert.match(html, /\.tabs \{[^}]*flex-wrap: wrap;/, 'the tab row fits 360 px');
});
