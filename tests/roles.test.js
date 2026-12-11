// Name and roles (team/ROLES.md; owner 16:34): every screen shows the name; admin „Admin · Prowadzący · imię”,
// conductor „Prowadzący · imię”, regular singer the name only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_LABELS } from '../public/js/labels.js';

const read = (p) => fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const app = read('js/app.js');
const html = read('index.html');
const css = read('styles.css');
const adminHtml = read('admin.html');
const adminJs = read('js/admin.js');

test('roles: which fields each kind of device gets, and which is active', () => {
  const src = /function roleFields\([\s\S]*?\n\}/.exec(app)[0];
  const roleFields = new Function(`${src}; return roleFields;`)();
  assert.deepEqual(roleFields({ admin: false, holding: false, viewSinger: false }), { fields: [], active: null }, 'a regular singer: no fields');
  assert.deepEqual(roleFields({ admin: false, holding: true, viewSinger: false }), { fields: ['conductor', 'me'], active: 'conductor' });
  assert.deepEqual(roleFields({ admin: false, holding: true, viewSinger: true }), { fields: ['conductor', 'me'], active: 'me' });
  assert.deepEqual(roleFields({ admin: true, holding: false, viewSinger: false }), { fields: ['admin', 'conductor', 'me'], active: 'me' });
  assert.deepEqual(roleFields({ admin: true, holding: true, viewSinger: false }).active, 'conductor');
  assert.deepEqual(roleFields({ admin: true, holding: true, viewSinger: true }).active, 'me');
});

test('roles: the name on every screen; fields only for role devices; a tap never takes over or sends anything', () => {
  for (const k of ['roles.admin', 'roles.conductor', 'roles.me', 'roles.aria']) assert.ok(DEFAULT_LABELS[k], k);
  assert.equal(DEFAULT_LABELS['roles.conductor'], 'Prowadzący');
  // the name: singing screen header (middle of the first row) and the waiting/Gospel screen
  assert.match(html, /<div class="header-mid"><span class="who-name" data-who><\/span><\/div>/);
  assert.match(/<main id="wait-view"[\s\S]*?<\/main>/.exec(html)[0], /<span class="who-name who-wait" data-who><\/span>/);
  assert.match(css, /\.who-name \{[^}]*line-height: 30px;/, 'no taller than the first header row');
  assert.match(css, /grid-template-areas:\s*"left mid right"\s*"center center center";/);
  // fields: hidden unless a role device; 56 px
  assert.match(html, /<nav id="role-bar" class="role-bar" hidden/);
  assert.match(css, /\.role-btn \{[^}]*min-height: 56px;/);
  const click = app.slice(app.indexOf("roleBar.addEventListener('click'"), app.indexOf('const peopleEls'));
  assert.match(click, /role === 'admin'[\s\S]*?window\.location\.assign\('\/admin'\)/);
  assert.match(click, /role === 'me'[\s\S]*?setViewAsSinger\(true\)/);
  assert.match(click, /else if \(holding\) \{\s*setViewAsSinger\(false\)/);
  assert.match(click, /window\.location\.assign\('\/admin#session'\)/, 'an admin who does not conduct is sent to the two-tap takeover');
  assert.ok(!/dispatchLeaderAction|sync\.|fetch\(/.test(click), 'a tap sends nothing and takes nothing over');
  const view = /function setViewAsSinger[\s\S]*?\n\}/.exec(app)[0];
  assert.ok(!/dispatchLeaderAction|sync\./.test(view), 'the participant view is local: conducting stays held');
  assert.match(app, /const conducting = \(\) => holding && !viewAsSinger;/);
  // dropped when conducting is lost, or received on an already joined page; kept on the first session of a page load
  assert.match(app, /if \(wasHolding !== holding && \(wasJoined \|\| !holding\)\) forgetViewAsSinger\(\);/);
  // /admin: the same row; the founder button is gone; an existing account is never overwritten
  assert.match(adminHtml, /<nav id="role-bar" class="role-bar"[\s\S]*?data-role="admin" aria-current="true"[\s\S]*?data-role="conductor"[\s\S]*?data-role="me"/);
  assert.ok(!adminHtml.includes('btn-enter-root') && !adminJs.includes('btnEnterRoot'));
  assert.match(adminJs, /if \(!stored\(MEMBER_KEY\) && rootMemberToken\) localStorage\.setItem\(MEMBER_KEY, rootMemberToken\);/);
  assert.match(adminJs, /showTab\('session'\);\s*setTimeout\(\(\) => document\.getElementById\('ss-take'\)\?\.scrollIntoView/);
  for (const v of Object.values(DEFAULT_LABELS)) assert.ok(!/pokój/i.test(v), v);
});
