// Lane S tests: admin auth, session, hand-off, admin endpoints, labels, routes, visibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, json } from './helpers.js';
import { parseDotEnv } from '../server/env.js';

const PIN = '4821-test-pin';
const KEY = 'fallback-key-xyz';

const post = (base, path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('.env parser', () => {
  const e = parseDotEnv('# c\nADMIN_PIN=1234\nexport A="x y"\nB=\'q\'\nC=v # note\nbad line\n');
  assert.deepEqual(e, { ADMIN_PIN: '1234', A: 'x y', B: 'q', C: 'v' });
});

test('admin PIN login, token, ADMIN_KEY fallback, lockout, no secret in logs', async () => {
  const srv = await startServer({ ADMIN_PIN: PIN, ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  try {
    assert.equal((await fetch(`${srv.base}/api/admin/graph`)).status, 401);

    const ok = await post(srv.base, '/api/admin/login', { pin: PIN });
    assert.equal(ok.status, 200);
    const { token } = await json(ok);
    assert.match(token, /^\d+\.[\w-]+$/);
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-token': token } })).status, 200);
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-token': token + 'x' } })).status, 401);
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-key': KEY } })).status, 200);

    // WS admin_subscribe with token
    const ws = await srv.openWs();
    ws.sendJson({ type: 'admin_subscribe', adminToken: token });
    await ws.nextMsg((m) => m.type === 'admin_graph_update');
    ws.close();

    for (let i = 0; i < 5; i++) assert.equal((await post(srv.base, '/api/admin/login', { pin: 'wrong' })).status, 401);
    const locked = await post(srv.base, '/api/admin/login', { pin: PIN });
    assert.equal(locked.status, 429);
    assert(Number(locked.headers.get('retry-after')) > 0);

    // tokens survive a restart (derived from secrets)
    await srv.restart();
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-token': token } })).status, 200);

    const logs = srv.logs();
    assert(!logs.includes(PIN), 'PIN leaked to logs');
    assert(!logs.includes(KEY), 'ADMIN_KEY leaked to logs');
  } finally {
    await srv.stop();
  }
});

test('admin disabled when neither ADMIN_PIN nor ADMIN_KEY is set', async () => {
  const srv = await startServer({ ENV_FILE: '/nonexistent' });
  try {
    assert.equal((await post(srv.base, '/api/admin/login', { pin: '' })).status, 503);
    assert.equal((await fetch(`${srv.base}/api/admin/graph?key=carmen-admin`)).status, 401);
  } finally {
    await srv.stop();
  }
});
