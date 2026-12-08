import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync('public/admin.html', 'utf8');
const js = fs.readFileSync('public/js/admin.js', 'utf8');

test('G1 admin login exchanges a PIN for a token and does not store the PIN', () => {
  assert.match(html, /id="admin-pin-input"/);
  assert.match(html, /PIN administratora/);
  assert.doesNotMatch(html, /ADMIN_KEY/);
  assert.match(js, /\/api\/admin\/login/);
  assert.match(js, /x-admin-token/);
  assert.match(js, /adminToken:\s*token/);
  assert.match(js, /cantare_admin_token_v1/);
  assert.doesNotMatch(js, /x-admin-key/);
  assert.doesNotMatch(js, /carmen_admin_key_v1/);
  assert.doesNotMatch(js, /localStorage\.setItem\(\s*ADMIN_TOKEN_STORAGE\s*,\s*pin\s*\)/);
  assert.doesNotMatch(`${html}\n${js}`, /pok[oó]j/i);
});
