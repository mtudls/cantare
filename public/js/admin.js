import { layoutTree, collapseDeep, holderMark } from './tree-layout.js';
import { t, setLabelOverrides } from './labels.js';
import { startAdminAutoUpdate, setAdminDirty, notifyAdminSaved } from './admin-autoupdate.js';

startAdminAutoUpdate();

const ADMIN_TOKEN_STORAGE = 'cantare_admin_token_v1';

const $ = (id) => document.getElementById(id);
const authView = $('auth-view');
const dashView = $('dash-view');
const loginForm = $('admin-login-form');
const pinInput = $('admin-pin-input');
const authErr = $('auth-err');
const liveStatus = $('live-status');
const btnAdminPhone = $('btn-admin-phone');
const btnLogout = $('btn-logout');
const phoneModal = $('phone-modal');
const phoneModalTitle = $('phone-modal-title');
const phoneQr = $('phone-qr');
const phoneModalLink = $('phone-modal-link');
const phoneModalErr = $('phone-modal-err');
const phoneModalHint = $('phone-modal-hint');
const phoneModalLeft = $('phone-modal-left');
const phoneCard = phoneModal?.querySelector('.phone-card');

const sTotal = $('s-total');
const sOnline = $('s-online');
const sDepth = $('s-depth');
const sLink = $('s-link');
const sQr = $('s-qr');
const sAnon = $('s-anon');

const treeSvg = $('tree-svg');
const inspTitle = $('insp-title');
const inspBody = $('insp-body');

let ws = null;
let selectedNodeId = null;
let offlineGraceTimer = null;
let activityPulseTimer = null;
let lastGraphSignature = '';

function triggerActivityPulse() {
  liveStatus.classList.remove('activity');
  void liveStatus.offsetWidth;
  liveStatus.classList.add('activity');
  clearTimeout(activityPulseTimer);
  activityPulseTimer = setTimeout(() => {
    liveStatus.classList.remove('activity');
  }, 950);
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmtTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return iso;
  }
}

function renderInspector(node) {
  if (!node) return;
  selectedNodeId = node.id;
  inspTitle.textContent = `${node.name || 'Anonim'} (${node.id})`;

  const methodLabel =
    node.method === 'root' ? 'Założyciel (Root)' : node.method === 'link' ? 'Zaproszenie' : 'Kod QR';

  const rows = [
    ['Imię / Pseudonim', node.anonymous ? 'Anonim (wejście anonimowe)' : node.name || '—'],
    ['Status', node.online ? (node.visible ? '🟢 Online · aplikacja na ekranie' : '🟢 Online · w tle') : '⚪ Offline'],
    ['Pokolenie (głębokość)', String(node.depth)],
    ['Wpuszczony przez', node.parentId || '—'],
    ['Metoda wejścia', methodLabel],
    ['Opis zaproszenia', node.linkLabel || '—'],
    ['Dołączył', fmtTime(node.joinedAt)],
    ['Utworzone linki', String(node.linksCount || 0)],
    ['Zaprosił (Link / QR)', `${node.stats?.invitedViaLink || 0} / ${node.stats?.invitedViaQr || 0}`],
  ];

  inspBody.innerHTML = rows
    .map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`)
    .join('');

  // „Ustaw jako prowadzącego” (owner request 09:23): only for a member whose phone is online now.
  if (node.online) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-gold';
    btn.id = 'insp-assign';
    btn.style.marginTop = '12px';
    btn.textContent = t('admin.assign');
    btn.addEventListener('click', () => assignConductor(node.id));
    inspBody.appendChild(btn);
  }
  if (assignMsg && assignMsg.id === node.id) {
    const p = document.createElement('p');
    p.id = 'insp-assign-msg';
    p.style.cssText = 'font-size:0.82rem;color:var(--muted);margin-top:8px;';
    p.textContent = assignMsg.text;
    inspBody.appendChild(p);
  }
}

let assignMsg = null; // kept across the ≤1 Hz inspector re-renders
async function assignConductor(memberId) {
  try {
    const res = await fetch('/api/admin/assign-conductor', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ memberId }),
    });
    if (res.status === 401) return forceLogin();
    const data = await res.json().catch(() => ({}));
    assignMsg = { id: memberId, text: data.ok ? t('admin.assign.done') : data.error === 'OFFLINE' ? t('admin.assign.offline') : data.message || `Błąd: ${data.error || res.status}` };
  } catch (err) {
    assignMsg = { id: memberId, text: `Błąd: ${err.message}` };
  }
  const node = lastGraph?.nodes.find((x) => x.id === memberId);
  if (node) renderInspector(node);
}

// Admin-edited labels apply here too; a failure just leaves the defaults.
fetch('/api/config')
  .then((r) => r.json())
  .then((cfg) => {
    if (!cfg?.labels) return;
    setLabelOverrides(cfg.labels);
    showHolderLegend();
    applyPhoneLabel();
    drawRoles();
    if (lastGraph) renderGraph(lastGraph);
  })
  .catch(() => {});

function applyPhoneLabel() {
  const lbl = t('admin.phone');
  if (btnAdminPhone) btnAdminPhone.textContent = lbl;
  if (phoneModalTitle) phoneModalTitle.textContent = t('admin.phone.title');
  if (phoneModalHint) phoneModalHint.textContent = t('admin.phone.hint');
}
applyPhoneLabel();

// G8 (owner request 12:42): the device that conducts now is marked in the tree. Null when nobody conducts.
let holderId = null;
function showHolderLegend() {
  const el = $('legend-holder');
  if (el) el.textContent = t('admin.tree.holder');
}
showHolderLegend();

const DIODES_STORAGE = 'cantare_admin_diodes_v1';
const diodesToggle = $('diodes-toggle');
let diodesOnly = false;
try {
  diodesOnly = localStorage.getItem(DIODES_STORAGE) === '1';
} catch {
  /* private mode */
}
let lastGraph = null;
if (diodesToggle) {
  diodesToggle.checked = diodesOnly;
  diodesToggle.addEventListener('change', () => {
    diodesOnly = diodesToggle.checked;
    try {
      localStorage.setItem(DIODES_STORAGE, diodesOnly ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (lastGraph) renderGraph(lastGraph);
  });
}

// Five-point star path centred on 0,0.
function starPath(r) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(Math.cos(a) * rr).toFixed(1)},${(Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

// Christmas tree (D17): star on top, rows 1,3,5…, edges under the diodes, trunk, legend below (in HTML).
function renderGraph(graph) {
  lastGraph = graph;
  const s = graph.summary;
  sTotal.textContent = String(s.totalNodes);
  sOnline.textContent = String(s.onlineNodes);
  sDepth.textContent = String(s.maxDepth);
  sLink.textContent = String(s.viaLink);
  sQr.textContent = String(s.viaQr);
  sAnon.textContent = String(s.anonymousCount || 0);

  const { nodes, collapsed, hidden } = collapseDeep(graph.nodes, { maxNodes: 2000, maxDepth: 3 });
  const diodes = diodesOnly || nodes.length > 160;
  const r = diodes ? 5 : 20;
  const roomy = nodes.length < 400;
  const layout = layoutTree(
    nodes,
    diodes ? { xGap: roomy ? 34 : 22, yGap: roomy ? 44 : 30, pad: 30 } : { xGap: 64, yGap: 78, pad: 56 }
  );
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pos = new Map(layout.placed.map((p) => [p.id, p]));
  const { width, height, trunk } = layout;
  treeSvg.setAttribute('width', String(width));
  treeSvg.setAttribute('height', String(height));
  treeSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const parts = [];
  parts.push(`<rect class="trunk" x="${trunk.x}" y="${trunk.y}" width="${trunk.w}" height="${trunk.h}" rx="4" />`);

  // Edges first so they sit under the diodes. Gold = link, dashed emerald = QR.
  for (const p of layout.placed) {
    if (p.parentId == null) continue;
    const parent = pos.get(p.parentId);
    if (!parent) continue;
    const n = byId.get(p.id);
    const isQr = n?.method === 'qr';
    const midY = (parent.y + p.y) / 2;
    parts.push(
      `<path class="edge ${isQr ? 'edge-qr' : 'edge-link'}" d="M${parent.x} ${parent.y + r}C${parent.x} ${midY},${p.x} ${midY},${p.x} ${p.y - r}" />`
    );
  }

  let holderGroup = '';
  for (const p of layout.placed) {
    const n = byId.get(p.id);
    if (!n) continue;
    const isRoot = n.parentId == null;
    const sel = n.id === selectedNodeId ? ' selected' : '';
    const state = n.online ? 'on' : 'off';
    const ring = n.online && n.visible ? `<circle class="vis-ring" r="${r + (diodes ? 3 : 5)}" />` : '';
    const holds = n.id === holderId;
    const more = n.hiddenCount ? `<text class="more" y="${r + 11}" text-anchor="middle">+${n.hiddenCount}</text>` : '';
    let body;
    if (isRoot) {
      body = `<path class="star ${state}" d="${starPath(diodes ? 11 : 26)}" />`;
    } else if (diodes) {
      body = `<circle class="diode ${state}" r="${r}" />`;
    } else {
      body = `<circle class="node-ring ${state} ${n.method === 'qr' ? 'qr' : 'link'}" r="${r}" />
        <text class="nm" y="4" text-anchor="middle">${esc((n.name || 'Anonim').slice(0, 10))}</text>`;
    }
    const group = `<g class="node-group${sel}${holds ? ' holder' : ''}" data-node-id="${esc(n.id)}" transform="translate(${p.x},${p.y})"><title>${esc(n.name || 'Anonim')} · ${esc(n.id)}</title>${ring}${body}${more}${holds ? holderMark(r, diodes, esc(t('admin.tree.holder')), n.hiddenCount ? 8 : 0) : ''}</g>`;
    if (holds) holderGroup = group; // drawn last, so its label is never under a neighbour
    else parts.push(group);
  }
  if (holderGroup) parts.push(holderGroup);
  if (collapsed) {
    parts.push(`<text class="collapsed-note" x="${width / 2}" y="${height - 8}" text-anchor="middle">Pokazano 3 poziomy; ukryto ${hidden} osób (liczby „+N” pod węzłami).</text>`);
  }
  treeSvg.innerHTML = parts.join('');

  if (selectedNodeId) {
    const updated = graph.nodes.find((x) => x.id === selectedNodeId);
    if (updated) renderInspector(updated);
  } else if (graph.nodes.length > 0) {
    renderInspector(graph.nodes[0]);
  }
}

// One delegated listener instead of one per node.
treeSvg.addEventListener('click', (e) => {
  const g = e.target.closest?.('.node-group');
  if (!g || !lastGraph) return;
  const found = lastGraph.nodes.find((x) => x.id === g.dataset.nodeId);
  if (found) {
    selectedNodeId = found.id;
    renderInspector(found);
    treeSvg.querySelectorAll('.node-group.selected').forEach((el) => el.classList.remove('selected'));
    g.classList.add('selected');
  }
});

function adminToken() {
  try {
    return localStorage.getItem(ADMIN_TOKEN_STORAGE) || '';
  } catch {
    return '';
  }
}

function authHeaders(extra = {}) {
  return { ...extra, 'x-admin-token': adminToken() };
}

function connectAdminWs() {
  const token = adminToken();
  if (!token) return;
  if (ws) ws.close();
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${window.location.host}/ws`);

  ws.addEventListener('open', () => {
    clearTimeout(offlineGraceTimer);
    liveStatus.classList.remove('pulsing', 'offline');
    liveStatus.textContent = '● Na żywo';
    ws.send(JSON.stringify({ type: 'admin_subscribe', adminToken: token }));
    window.dispatchEvent(new CustomEvent('cantare:admin-ws', { detail: { open: true } })); // „Przejmij prowadzenie” enabled
  });

  ws.addEventListener('message', (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    if (msg.type === 'admin_error') {
      localStorage.removeItem(ADMIN_TOKEN_STORAGE);
      authView.hidden = false;
      dashView.hidden = true;
      authErr.textContent = msg.message || 'Brak autoryzacji.';
      authErr.hidden = false;
      return;
    }

    if (msg.type === 'admin_playlist') {
      window.dispatchEvent(new CustomEvent('cantare:admin-playlist', { detail: msg }));
      return;
    }

    if (msg.type === 'admin_homes') {
      window.dispatchEvent(new CustomEvent('cantare:admin-homes', { detail: msg }));
      return;
    }

    if (msg.type === 'admin_phone_logged_in') {
      onPhoneLoggedIn();
      return;
    }

    if (msg.type === 'admin_session') {
      // this device conducts if its account owns the conducting and has not lent it (its page may be closed right now)
      conductingMemberId = msg.holder === 'owner' ? msg.ownerMemberId || null : null;
      const next = msg.holderConnected ? msg.holderMemberId || null : null;
      if (next !== holderId) {
        holderId = next;
        if (lastGraph) renderGraph(lastGraph);
      }
      window.dispatchEvent(new CustomEvent('cantare:admin-session', { detail: msg }));
      return;
    }

    if (msg.type === 'admin_graph_update') {
      authView.hidden = true;
      dashView.hidden = false;
      authErr.hidden = true;
      if (msg.rootMemberToken) {
        // Hand the root token over through same-origin localStorage, never in a URL (access logs).
        rootMemberToken = msg.rootMemberToken;
        drawRoles();
      }
      if (msg.announcement && announcementInput) {
        savedAnnouncement = msg.announcement.text || '';
        if (!announcementDirty) announcementInput.value = savedAnnouncement;
      }
      const sig = `${msg.graph?.summary?.totalNodes}:${msg.graph?.summary?.onlineNodes}:${msg.graph?.edges?.length}`;
      if (lastGraphSignature && sig !== lastGraphSignature) {
        triggerActivityPulse();
      }
      lastGraphSignature = sig;
      renderGraph(msg.graph);
    }
  });

  ws.addEventListener('close', () => {
    window.dispatchEvent(new CustomEvent('cantare:admin-ws', { detail: { open: false } })); // takeover disabled offline
    // Pulse calmly while reconnecting; only switch to settled offline text after 6s
    liveStatus.classList.add('pulsing');
    clearTimeout(offlineGraceTimer);
    offlineGraceTimer = setTimeout(() => {
      liveStatus.classList.remove('pulsing');
      liveStatus.classList.add('offline');
      liveStatus.textContent = '○ Rozłączono';
    }, 6000);

    if (adminToken()) {
      setTimeout(() => connectAdminWs(), 2200);
    }
  });
}

pinInput?.addEventListener('input', () => {
  setAdminDirty('login', pinInput.value.length > 0);
});

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = pinInput.value;
  if (!pin) return;
  authErr.hidden = true;
  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      const wait = data.retryAfterSec ? ` Odczekaj ${data.retryAfterSec} s.` : '';
      const message =
        data.error === 'LOCKED'
          ? `Za dużo prób.${wait}`
          : data.error === 'ADMIN_DISABLED'
            ? 'Panel jest wyłączony.'
            : 'Nieprawidłowy PIN.';
      throw new Error(message);
    }
    localStorage.setItem(ADMIN_TOKEN_STORAGE, data.token);
    pinInput.value = '';
    notifyAdminSaved('login');
    connectAdminWs();
  } catch (err) {
    authErr.textContent = err.message || 'Nieprawidłowy PIN.';
    authErr.hidden = false;
  }
});

// ==================== ROLES (team/ROLES.md): „Admin” · „Prowadzący” · „<imię>” ====================
// „Admin” is this page. „Prowadzący”: a device that conducts goes to its controls; otherwise to „Przejmij
// prowadzenie” on Kolędowanie (two taps there; this field never takes over by itself). The name: the regular
// participant view. A browser that never joined uses the founder account, as „Wejdź jako Założyciel” did.
let conductingMemberId = null; // the account that owns the conducting and has not lent it (admin_session)
let rootMemberToken = null;
const MEMBER_KEY = 'carmen_member_token_v1'; // sync.js MEMBER_STORAGE_KEY
const stored = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
function drawRoles() {
  const me = document.querySelector('#role-bar [data-role="me"]');
  if (!me) return;
  document.querySelector('#role-bar [data-role="admin"]').textContent = t('roles.admin');
  document.querySelector('#role-bar [data-role="conductor"]').textContent = t('roles.conductor');
  me.textContent = stored(MEMBER_KEY) ? stored('cantare_member_name_v1') || t('roles.me') : rootMemberToken ? 'Założyciel' : t('roles.me');
}
drawRoles();
function goToApp(viewSinger) {
  try {
    if (!stored(MEMBER_KEY) && rootMemberToken) localStorage.setItem(MEMBER_KEY, rootMemberToken); // never overwrites an account
    if (viewSinger) sessionStorage.setItem('cantare_view_singer_v1', '1');
    else sessionStorage.removeItem('cantare_view_singer_v1');
  } catch {
    /* private mode: the app opens at its gate */
  }
  window.location.assign('/');
}
document.getElementById('role-bar')?.addEventListener('click', (e) => {
  const role = e.target.closest('.role-btn')?.dataset.role;
  if (role === 'me') {
    goToApp(true);
  } else if (role === 'conductor') {
    const mine = conductingMemberId && conductingMemberId === stored('cantare_member_id_v1');
    if (mine) return goToApp(false); // this device's account conducts: its controls
    showTab('session');
    setTimeout(() => document.getElementById('ss-take')?.scrollIntoView({ block: 'center' }), 400);
  }
});

function forceLogin() {
  localStorage.removeItem(ADMIN_TOKEN_STORAGE);
  if (ws) ws.close();
  dashView.hidden = true;
  authView.hidden = false;
  authErr.textContent = 'Sesja wygasła. Zaloguj się ponownie.';
  authErr.hidden = false;
}

btnLogout.addEventListener('click', () => {
  localStorage.removeItem(ADMIN_TOKEN_STORAGE);
  if (ws) ws.close();
  dashView.hidden = true;
  authView.hidden = false;
  pinInput.value = '';
});

// ==================== „+ do playlisty” (team/PLAYLIST.md; fired by Śpiewnik, which may be open while the
// Kolędowanie tab was never loaded) ====================
window.addEventListener('cantare:playlist-add', async (e) => {
  const id = e.detail?.id;
  const done = (ok, already, message) =>
    window.dispatchEvent(new CustomEvent('cantare:playlist-added', { detail: { id, ok, already, message } }));
  if (!id) return;
  try {
    const res = await fetch('/api/admin/playlist/add', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id }),
    });
    if (res.status === 401) return forceLogin();
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) return done(false, false, t('playlist.saveFailed'));
    done(true, Boolean(data.already), t(data.already ? 'playlist.already' : 'playlist.added'));
  } catch {
    done(false, false, t('playlist.saveFailed'));
  }
});

// ==================== ADMIN PHONE QR HANDOFF (design team/ADMIN-0175.md §3) ====================
// The one-time code lives only while this sheet is open: a new sheet replaces it, closing kills it, 10 min at most.
let phoneCode = null;
let phoneExpiresAt = 0;
let phoneTick = 0;
let phoneDoneTimer = 0;

function drawPhoneLeft() {
  if (!phoneCode) return;
  const leftMs = phoneExpiresAt - Date.now();
  if (leftMs <= 0) {
    clearInterval(phoneTick);
    phoneCode = null; // dead on the server too
    phoneQr.innerHTML = '';
    phoneModalLink.hidden = true;
    phoneModalLeft.textContent = t('admin.phone.expired');
    return;
  }
  phoneModalLeft.textContent = t('admin.phone.left', { m: Math.ceil(leftMs / 60000) });
}

async function openAdminPhoneQr() {
  if (!adminToken() || !phoneModal) return;
  applyPhoneLabel();
  clearTimeout(phoneDoneTimer);
  phoneCard.classList.remove('done');
  phoneQr.innerHTML = '';
  phoneModalLink.textContent = '';
  phoneModalLink.removeAttribute('href');
  phoneModalLink.hidden = true;
  phoneModalLeft.textContent = '';
  phoneModalErr.hidden = true;
  phoneModal.hidden = false;
  try {
    const [res, qr] = await Promise.all([
      fetch('/api/admin/handoff', { method: 'POST', headers: authHeaders() }),
      import('./qr.js'),
    ]);
    if (res.status === 401) {
      phoneModal.hidden = true;
      return forceLogin();
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.path) throw new Error(data.error || `Błąd ${res.status}`);
    if (phoneModal.hidden) return cancelPhoneCode(data.code); // closed while the request ran
    const url = `${window.location.origin}${data.path}`;
    phoneCode = data.code;
    phoneExpiresAt = Date.now() + (data.expiresAt - (data.serverTime || Date.now()));
    phoneQr.innerHTML = qr.renderQrSvg(url, { fg: '#f6f1e7', label: t('admin.phone') });
    phoneModalLink.href = url;
    phoneModalLink.textContent = url;
    phoneModalLink.hidden = false;
    clearInterval(phoneTick);
    phoneTick = setInterval(drawPhoneLeft, 1000);
    drawPhoneLeft();
  } catch (err) {
    phoneModalErr.textContent = err.message || 'Nie udało się utworzyć kodu.';
    phoneModalErr.hidden = false;
  }
}

function cancelPhoneCode(code) {
  if (!code) return;
  fetch('/api/admin/handoff/cancel', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ code }),
    keepalive: true,
  }).catch(() => {});
}

function closeAdminPhoneQr() {
  if (!phoneModal || phoneModal.hidden) return;
  phoneModal.hidden = true;
  clearInterval(phoneTick);
  clearTimeout(phoneDoneTimer);
  cancelPhoneCode(phoneCode);
  phoneCode = null;
}

// The phone used the code: say so in the sheet, then close it. The laptop stays logged in.
function onPhoneLoggedIn() {
  if (!phoneModal || phoneModal.hidden || !phoneCode) return;
  phoneCode = null; // used: nothing left to cancel
  clearInterval(phoneTick);
  phoneCard.classList.add('done');
  phoneModalLeft.textContent = t('admin.phone.done');
  phoneDoneTimer = setTimeout(closeAdminPhoneQr, 2500);
}

btnAdminPhone?.addEventListener('click', openAdminPhoneQr);
phoneModal?.addEventListener('click', (e) => {
  if (e.target === phoneModal) closeAdminPhoneQr();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAdminPhoneQr();
});
window.addEventListener('pagehide', () => cancelPhoneCode(phoneCode));

async function claimAdminHandoff(code) {
  try {
    const res = await fetch('/api/admin/handoff/claim', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      if (!adminToken()) {
        authErr.textContent = t('admin.phone.invalid'); // calm message above the PIN form
        authErr.hidden = false;
      } else {
        connectAdminWs();
      }
      return;
    }
    localStorage.setItem(ADMIN_TOKEN_STORAGE, data.token);
    authErr.hidden = true;
    connectAdminWs();
  } catch {
    if (adminToken()) connectAdminWs();
    else {
      authErr.textContent = t('admin.phone.offline');
      authErr.hidden = false;
    }
  }
}

// The code arrives in the fragment (#k=…), which never reaches a server. Take it out of the address bar and the
// history entry BEFORE anything else runs.
const initialHandoffCode = (/^#k=([\w-]{8,})$/.exec(window.location.hash) || [])[1] || null;
if (initialHandoffCode) {
  try {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    /* ignore */
  }
  claimAdminHandoff(initialHandoffCode);
} else if (adminToken()) {
  connectAdminWs();
}

// ==================== ADMIN ANNOUNCEMENT COMPOSER ====================
const announcementForm = $('admin-announcement-form');
const announcementInput = $('admin-announcement-input');
const btnClearAnnouncement = $('btn-clear-announcement');
const announcementStatus = $('admin-announcement-status');
let savedAnnouncement = '';
let announcementDirty = false;

announcementInput?.addEventListener('input', () => {
  announcementDirty = announcementInput.value !== savedAnnouncement;
  setAdminDirty('announcement', announcementDirty);
});

async function sendAdminAnnouncement(text) {
  if (!adminToken()) return;
  announcementStatus.textContent = 'Wysyłam…';
  try {
    const res = await fetch('/api/admin/announcement', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Błąd');
    savedAnnouncement = data.text || '';
    announcementDirty = false;
    announcementStatus.textContent = data.text
      ? 'Komunikat wyświetlony u wszystkich kolędników.'
      : 'Komunikat ukryty.';
    notifyAdminSaved('announcement');
  } catch (err) {
    announcementStatus.textContent = `Błąd: ${err.message}`;
  }
}

announcementForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  sendAdminAnnouncement(announcementInput.value.trim());
});

btnClearAnnouncement?.addEventListener('click', () => {
  announcementInput.value = '';
  sendAdminAnnouncement('');
});

// ==================== DYNAMIC LOGO MANAGER ====================
const logoPreview = $('admin-logo-preview');
const logoFileInput = $('admin-logo-file');
const btnResetLogo = $('btn-reset-logo');
const logoStatus = $('admin-logo-status');

function resizeImageToPng(file, size) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => {
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

if (logoFileInput) {
  logoFileInput.addEventListener('change', async () => {
    const file = logoFileInput.files?.[0];
    if (!file) return;
    if (!adminToken()) return;
    setAdminDirty('logo', true);
    logoStatus.textContent = 'Zapisuję nowe logo…';
    try {
      const png512 = await resizeImageToPng(file, 512);
      const png192 = await resizeImageToPng(file, 192);
      const res = await fetch('/api/admin/logo', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ png512, png192 }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Błąd zapisu');
      logoPreview.src = `/api/logo/192.png?v=${data.version}`;
      logoStatus.textContent = `Zapisano logo (wersja #${data.version}) — manifest PWA zaktualizowany.`;
      notifyAdminSaved('logo');
    } catch (err) {
      setAdminDirty('logo', false);
      logoStatus.textContent = `Błąd: ${err.message}`;
    } finally {
      logoFileInput.value = '';
    }
  });
}

if (btnResetLogo) {
  btnResetLogo.addEventListener('click', async () => {
    if (!adminToken()) return;
    logoStatus.textContent = 'Przywracam domyślne logo…';
    try {
      const res = await fetch('/api/admin/logo', {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Błąd');
      logoPreview.src = `/api/logo/192.png?v=${data.version}`;
      logoStatus.textContent = 'Przywrócono domyślną gwiazdę Cantare.';
    } catch (err) {
      logoStatus.textContent = `Błąd: ${err.message}`;
    }
  });
}

// ==================== Tabs (G6): laptop layout; panels load on first open ====================
const tabButtons = Array.from(document.querySelectorAll('.tab[data-tab]'));
const tabPages = Array.from(document.querySelectorAll('.tab-page[data-page]'));
const tabLoaders = {
  labels: () =>
    import('./admin-labels.js').then((m) =>
      m.mountLabelsAdmin(document.getElementById('labels-panel'), {
        getAuthHeaders: (extra = {}) => authHeaders(extra),
        onUnauthorized: forceLogin,
      })
    ),
  session: () =>
    import('./admin-session.js').then((m) =>
      m.mountSessionAdmin(document.getElementById('session-panel'), {
        getAuthHeaders: (extra = {}) => authHeaders(extra),
        onUnauthorized: forceLogin,
      })
    ),
  carols: () =>
    import('./admin-carols.js').then((m) =>
      m.mountCarolsAdmin(document.getElementById('carols-panel'), { getAuthHeaders: (extra = {}) => authHeaders(extra) })
    ),
};
const tabLoaded = new Set();
function showTab(name) {
  for (const b of tabButtons) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of tabPages) p.hidden = p.dataset.page !== name;
  if (!tabLoaded.has(name) && tabLoaders[name]) {
    tabLoaded.add(name);
    tabLoaders[name]().catch((err) => {
      tabLoaded.delete(name);
      console.error(err);
    });
  }
  try {
    history.replaceState(null, '', `#${name}`);
  } catch {
    /* ignore */
  }
}
for (const b of tabButtons) b.addEventListener('click', () => showTab(b.dataset.tab));
const initialTab = (location.hash || '').slice(1);
if (tabButtons.some((b) => b.dataset.tab === initialTab)) showTab(initialTab);
