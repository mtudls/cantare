// Hotfix 0.17.8, iPhone install and „no voids”, in Playwright WebKit with the iPhone device profile (Safari UA, touch).
// The home-screen launch is simulated as it happens on iOS: a FRESH storage context, navigator.standalone = true,
// opened at the address Safari had at „Do ekranu początkowego”.
// Run inside the Playwright image (see team/GATE.md): PW_DIR=/pw SHOTS=/shots node tests/e2e/ios-webkit.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startServer } from '../helpers.js';

const { webkit, devices } = createRequire(`${process.env.PW_DIR || process.cwd()}/`)('playwright');
const OUT = process.env.SHOTS || fs.mkdtempSync('/tmp/cantare-ios-');
const KEY = 'ios-key';
const H = { 'x-admin-key': KEY };
const IPHONE = devices['iPhone 13'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) fails += 1; console.log(ok ? 'OK  ' : 'FAIL', name, extra); };
let n = 0;
const shot = (page, label) => page.screenshot({ path: `${OUT}/ios-${String(++n).padStart(2, '0')}-${label}.png` });
const errors = [];

const browser = await webkit.launch();
const STANDALONE = `Object.defineProperty(navigator, 'standalone', { get: () => true });`;
const SHARE_STUB = `window.__shared = []; navigator.share = (d) => { window.__shared.push(d); return Promise.resolve(); };`;
async function ctx({ standalone = false } = {}) {
  const c = await browser.newContext({ ...IPHONE, locale: 'pl-PL' });
  await c.addInitScript(SHARE_STUB);
  if (standalone) await c.addInitScript(STANDALONE);
  const page = await c.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  return page;
}
const vis = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);
const txt = (page, sel) => page.evaluate((s) => (document.querySelector(s) || {}).textContent || '', sel);
const addr = (page) => page.evaluate(() => location.pathname + location.search);
const nodes = async (srv) => (await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json()).graph.nodes;
async function rootQr(srv) {
  const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
  const ws = await srv.openWs(); ws.send(JSON.stringify({ type: 'auth_member', memberToken: g.rootMemberToken }));
  const p = (await ws.nextMsg((m) => m.type === 'member_authed')).profile; ws.close();
  return p.qrToken;
}
async function join(page, srv, path, name) {
  await page.goto(srv.base + path); await sleep(900);
  await page.fill('#gate-name-input', name); await page.click('#btn-gate-enter'); await sleep(2200);
}
const waitAddr = async (page, re, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(await addr(page))) return true; await sleep(100); } return false; };

const srv = await startServer({ ADMIN_KEY: KEY });
const srvShort = await startServer({ ADMIN_KEY: KEY, INSTALL_TTL_MS: '1500' });
try {
  check('engine is WebKit with the iPhone Safari UA', /iPhone.*AppleWebKit.*Safari/.test(IPHONE.userAgent) && browser.browserType().name() === 'webkit');
  const qr = await rootQr(srv);

  // ---- 1. a visitor at the generic address: told in one sentence how to join ----
  const V = await ctx();
  await V.goto(srv.base + '/'); await sleep(1200);
  check('generic address: the gate says how to join', (await vis(V, '#gate-locked')) && /Poproś kogoś z grupy, żeby stuknął „Zaproś” i pokazał Ci kod QR/.test(await txt(V, '#gate-locked')), (await txt(V, '#gate-locked .lobby-hint')).trim());
  check('generic address in Safari: no home-screen sentence', !(await vis(V, '#gate-locked-ios')));
  await shot(V, 'generic-visitor-gate');

  // ---- 2. Ola joins in Safari ----
  const S = await ctx();
  await join(S, srv, '/q/' + qr, 'Ola');
  check('Safari: Ola is on the singing screen', await vis(S, '#stage-view'));
  check('Safari: the address became her personal invite with a one-time claim', await waitAddr(S, /^\/q\/[\w-]+\?a=[\w-]{16,64}$/), await addr(S));
  const claimAddr = await addr(S);
  const olaQr = /^\/q\/([\w-]+)/.exec(claimAddr)[1];
  check('Safari: it is HER invite, not the one she came in with', olaQr !== qr);
  const href = await S.evaluate(() => document.querySelector('link[rel="manifest"]').getAttribute('href'));
  const startUrl = (await (await fetch(srv.base + href)).json()).start_url;
  check('Safari: the manifest starts the home-screen app at the same address', startUrl === claimAddr, startUrl.replace(/a=.*/, 'a=…'));
  const HINT = '#follower-dock [data-install-ios]';
  check('Safari: install hint with the share glyph, says the app opens with your account', (await vis(S, HINT)) && (await vis(S, HINT + ' svg.ios-share')) && /Do ekranu początkowego.*Aplikacja otworzy się z Twoim kontem/.test(await txt(S, HINT)), (await txt(S, HINT)).replace(/\s+/g, ' ').trim());
  const hb = await S.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.right, innerWidth]; }, HINT);
  check('Safari: the hint fits the screen', hb[0] >= 0 && hb[1] <= hb[2], hb.map(Math.round).join(','));
  check('Safari: nothing offers to move the app (owner 16:18)', !(await vis(S, '[data-move-app]')) && !/Przenieś moją aplikację/.test(await S.evaluate(() => [...document.querySelectorAll('button, a')].filter((e) => e.getClientRects().length).map((e) => e.textContent).join(' | '))));
  await shot(S, 'safari-stage-hint');

  // ---- 3. everything shared from Safari is personal ----
  await S.click('#stage-view [data-share-open]'); await sleep(600);
  const link = await S.evaluate(() => document.getElementById('share-qr-box').dataset.url);
  check('„Zaproś”: the QR carries her personal invite, without the claim', link === `${srv.base}/q/${olaQr}`, link.replace(/\/q\/.*/, '/q/…'));
  await S.click('#btn-share-send'); await sleep(200);
  const shared = await S.evaluate(() => window.__shared);
  check('„Wyślij zaproszenie” hands iOS exactly that link (not the page address, not the root)', shared.length === 1 && shared[0].url === link, JSON.stringify(shared).replace(/\/q\/[\w-]+/g, '/q/…'));
  await shot(S, 'safari-share-sheet');
  await S.click('#btn-close-share');
  check('Safari’s own share sheet would share the page address: personal, never the root', /^\/q\//.test(await addr(S)));
  const before = (await nodes(srv)).length;

  // ---- 4. a friend opens the address Safari shows (not standalone): an ordinary invite; the claim is NOT used ----
  const F = await ctx();
  await F.goto(srv.base + claimAddr); await sleep(3200);
  check('friend: name gate with Ola’s invitation, not her account', (await vis(F, '#gate-name')) && !(await vis(F, '#stage-view')));
  check('friend: the claim left the address at once (it cannot be put on THEIR home screen)', (await addr(F)) === `/q/${olaQr}`, await addr(F));
  check('friend: the manifest still starts at the root', (await F.evaluate(() => document.querySelector('link[rel="manifest"]').getAttribute('href'))) === '/manifest.webmanifest');
  await shot(F, 'friend-opens-safari-address');

  // ---- 5. the home-screen app: fresh storage, standalone, opened at that address ----
  const A = await ctx({ standalone: true });
  await A.goto(srv.base + claimAddr); await sleep(3000);
  check('installed app: straight onto the singing screen, no gate', (await vis(A, '#stage-view')) && !(await vis(A, '#gate-view')));
  const tokS = await S.evaluate(() => localStorage.getItem('carmen_member_token_v1'));
  const tokA = await A.evaluate(() => localStorage.getItem('carmen_member_token_v1'));
  check('installed app: the SAME member (same credential), no new node in the tree', tokA === tokS && (await nodes(srv)).length === before, `${(await nodes(srv)).length} nodes`);
  check('installed app: its address is the personal invite; no claim, no install hint', (await addr(A)) === `/q/${olaQr}` && !(await vis(A, HINT)), await addr(A));
  await shot(A, 'installed-app-same-account');

  // ---- 6. Safari still works, and gets a fresh claim for a later install ----
  await S.reload(); await sleep(2500);
  check('Safari after the install: still Ola, on the singing screen', (await vis(S, '#stage-view')) && (await S.evaluate(() => localStorage.getItem('carmen_member_token_v1'))) === tokS);
  check('Safari: a new claim replaced the used one', (await waitAddr(S, /^\/q\/[\w-]+\?a=[\w-]{16,64}$/)) && (await addr(S)) !== claimAddr);

  // ---- 7. the same address a second time (claim used): the name gate under Ola, with a calm message ----
  const A2 = await ctx({ standalone: true });
  await A2.goto(srv.base + claimAddr); await sleep(3200);
  check('used claim: calm message and the name gate, never the locked gate', (await vis(A2, '#gate-name')) && !(await vis(A2, '#gate-locked')) && !(await vis(A2, '#gate-error')));
  check('used claim: says what to do', /Nie udało się otworzyć tu Twojego konta\. Podaj imię, aby wejść\./.test(await txt(A2, '.toast')), await txt(A2, '.toast'));
  await shot(A2, 'used-claim-name-gate');
  await A2.fill('#gate-name-input', 'Ola 2'); await A2.click('#btn-gate-enter'); await sleep(2200);
  const all = await nodes(srv);
  const child = all.find((x) => x.name === 'Ola 2');
  check('used claim: entering a name joins, rooted under Ola in the tree', (await vis(A2, '#stage-view')) && child && child.parentId === all.find((x) => x.name === 'Ola').id, child ? `parent ${child.parentId}` : 'no node');

  // ---- 8. expired claim (second server, claims live 1.5 s) ----
  const qr2 = await rootQr(srvShort);
  const S2 = await ctx();
  await join(S2, srvShort, '/q/' + qr2, 'Jan');
  await waitAddr(S2, /\?a=/);
  const oldAddr = await addr(S2);
  await sleep(2000);
  const A3 = await ctx({ standalone: true });
  await A3.goto(srvShort.base + oldAddr); await sleep(3200);
  check('expired claim: the name gate with the calm message', (await vis(A3, '#gate-name')) && !(await vis(A3, '#gate-locked')) && /Podaj imię, aby wejść/.test(await txt(A3, '.toast')));
  await shot(A3, 'expired-claim-name-gate');

  // ---- 9. garbage claim, and the installed app opened at the root with no account ----
  const A4 = await ctx({ standalone: true });
  await A4.goto(`${srv.base}/q/${olaQr}?a=AAAAAAAAAAAAAAAAAAAAAAAA`); await sleep(3200);
  check('unknown claim: name gate, not a dead end', (await vis(A4, '#gate-name')) && !(await vis(A4, '#gate-locked')));
  const A5 = await ctx({ standalone: true });
  await A5.goto(srv.base + '/'); await sleep(1500);
  check('installed app at the root with no account: told how to bring the account over', (await vis(A5, '#gate-locked')) && (await vis(A5, '#gate-locked-ios')) && /Safari.*Do ekranu początkowego/.test(await txt(A5, '#gate-locked-ios')), (await txt(A5, '#gate-locked-ios')).trim());
  await shot(A5, 'installed-app-root-no-account');

  // ---- 10. the hint can be dismissed; the address stays claimable for a later install ----
  await S.click(HINT + ' [data-install-ios-close]'); await sleep(300);
  check('hint dismissed; the address keeps the claim', !(await vis(S, HINT)) && /\?a=/.test(await addr(S)));

  // ---- 11. 0.18.0: „Zaproś” shows the QR code on request; kolędowanie domowe in Safari and in the installed app ----
  await S.click('#stage-view [data-share-open]'); await sleep(500);
  check('Safari „Zaproś”: two buttons, no QR code yet', (await vis(S, '#btn-share-send')) && (await vis(S, '#btn-share-qr')) && !(await vis(S, '#share-qr-box')));
  await S.click('#btn-share-qr'); await sleep(900);
  check('Safari: „Pokaż kod QR” draws it, with „Zeskanuj aparatem telefonu”', (await S.evaluate(() => !!document.querySelector('#share-qr-box svg'))) && /Zeskanuj aparatem telefonu/.test(await txt(S, '#share-modal .modal-sheet')));
  await shot(S, 'safari-share-qr');
  await S.click('#btn-close-share');
  const HL = '#follower-dock [data-home-open]';
  const hl = await S.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left, r.right, r.height, innerWidth]; }, HL);
  check('Safari: the line „Kolędowanie domowe”, 56 px, inside the screen', (await vis(S, HL)) && (await txt(S, HL)).trim() === 'Kolędowanie domowe' && hl[2] >= 56 && hl[0] >= 0 && hl[1] <= hl[3], hl.map(Math.round).join(','));
  await S.click(HL); await sleep(400);
  await shot(S, 'safari-home-sheet');
  await S.click('#btn-home-start'); await sleep(1500);
  check('Safari: Ola conducts her kolędowanie domowe; her address keeps her account', (await vis(S, '#leader-dock')) && (await vis(S, '#btn-play-pause')) && /^\/q\//.test(await addr(S)));
  // an installed app with its own account opens Ola's invite: same account, no name form, in her kolędowanie domowe
  const T = await ctx({ standalone: true });
  await join(T, srv, '/q/' + (await rootQr(srv)), 'Tomek');
  const tomekId = await T.evaluate(() => localStorage.getItem('cantare_member_id_v1'));
  const peopleBefore = (await nodes(srv)).length;
  await T.goto(`${srv.base}/q/${olaQr}`); await sleep(3000);
  check('installed app opens her invite: no name form, same account, nobody new', !(await vis(T, '#gate-view')) && (await T.evaluate(() => localStorage.getItem('cantare_member_id_v1'))) === tomekId && (await nodes(srv)).length === peopleBefore);
  check('…and he is in it: „Kolędowanie domowe · prowadzi Ola”', (await txt(T, HL)).trim() === 'Kolędowanie domowe · prowadzi Ola' && (await vis(T, HL)), await txt(T, HL));
  await shot(T, 'installed-app-in-home');
  await T.click(HL); await sleep(400); await T.click('#btn-home-leave'); await sleep(1200);
  check('„Wróć do wspólnego kolędowania” works there', (await txt(T, HL)).trim() === 'Kolędowanie domowe');

  check('no JS errors in WebKit', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  await browser.close();
  await srv.stop();
  await srvShort.stop();
}
console.log(fails ? `ios webkit: ${fails} FAILED` : 'ios webkit: all OK');
process.exit(fails ? 1 : 0);
