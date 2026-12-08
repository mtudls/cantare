const ADMIN_TOKEN_STORAGE = 'cantare_admin_token_v1';

const $ = (id) => document.getElementById(id);
const authView = $('auth-view');
const dashView = $('dash-view');
const loginForm = $('admin-login-form');
const pinInput = $('admin-pin-input');
const authErr = $('auth-err');
const liveStatus = $('live-status');
const btnEnterRoot = $('btn-enter-root');
const btnLogout = $('btn-logout');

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
    node.method === 'root' ? 'Założyciel (Root)' : node.method === 'link' ? 'Link zaproszenia' : 'Kod QR';

  const rows = [
    ['Imię / Pseudonim', node.anonymous ? 'Anonim (wejście anonimowe)' : node.name || '—'],
    ['Status', node.online ? '🟢 Online' : '⚪ Offline'],
    ['Pokolenie (głębokość)', String(node.depth)],
    ['Wpuszczony przez', node.parentId || '—'],
    ['Metoda wejścia', methodLabel],
    ['Opis linku', node.linkLabel || '—'],
    ['Dołączył', fmtTime(node.joinedAt)],
    ['Utworzone linki', String(node.linksCount || 0)],
    ['Zaprosił (Link / QR)', `${node.stats?.invitedViaLink || 0} / ${node.stats?.invitedViaQr || 0}`],
  ];

  inspBody.innerHTML = rows
    .map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`)
    .join('');
}

function computeTreeLayout(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, { ...n, children: [] }]));
  let root = null;
  for (const n of byId.values()) {
    if (n.parentId && byId.has(n.parentId)) {
      byId.get(n.parentId).children.push(n);
    } else if (n.parentId === null) {
      root = n;
    }
  }
  if (!root) return { positioned: [], width: 600, height: 360 };

  const xStep = 136;
  const yStep = 108;
  let leafIndex = 0;

  function assignCoords(node, depth) {
    node.y = 66 + depth * yStep;
    if (node.children.length === 0) {
      node.x = 80 + leafIndex * xStep;
      leafIndex += 1;
    } else {
      node.children.forEach((ch) => assignCoords(ch, depth + 1));
      const first = node.children[0].x;
      const last = node.children[node.children.length - 1].x;
      node.x = (first + last) / 2;
    }
  }

  assignCoords(root, 0);

  const positioned = Array.from(byId.values());
  const maxX = positioned.reduce((m, n) => Math.max(m, n.x), 200);
  const maxY = positioned.reduce((m, n) => Math.max(m, n.y), 200);

  return {
    positioned,
    byId,
    width: Math.max(640, maxX + 100),
    height: Math.max(380, maxY + 90),
  };
}

function renderGraph(graph) {
  const s = graph.summary;
  sTotal.textContent = String(s.totalNodes);
  sOnline.textContent = String(s.onlineNodes);
  sDepth.textContent = String(s.maxDepth);
  sLink.textContent = String(s.viaLink);
  sQr.textContent = String(s.viaQr);
  sAnon.textContent = String(s.anonymousCount || 0);

  const { positioned, byId, width, height } = computeTreeLayout(graph.nodes);
  treeSvg.setAttribute('width', String(width));
  treeSvg.setAttribute('height', String(height));
  treeSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

  let svgHtml = '';

  for (const edge of graph.edges) {
    const p = byId?.get(edge.from);
    const c = byId?.get(edge.to);
    if (!p || !c) continue;
    const midY = (p.y + c.y) / 2;
    const isQr = edge.method === 'qr';
    const stroke = isQr ? '#6ee7b7' : '#f4c76b';
    const dash = isQr ? 'stroke-dasharray="6 5"' : '';
    svgHtml += `<path d="M ${p.x} ${p.y + 24} C ${p.x} ${midY}, ${c.x} ${midY}, ${c.x} ${c.y - 24}" fill="none" stroke="${stroke}" stroke-width="2" ${dash} opacity="0.78" />`;
    if (edge.linkLabel) {
      const lx = (p.x + c.x) / 2;
      svgHtml += `<text x="${lx}" y="${midY - 4}" text-anchor="middle" fill="rgba(245,216,154,0.75)" font-size="9">${esc(edge.linkLabel.slice(0, 14))}</text>`;
    }
  }

  for (const n of positioned) {
    const isRoot = n.parentId === null;
    const isSelected = n.id === selectedNodeId;
    const stroke = isSelected
      ? '#ffffff'
      : isRoot
        ? '#f4c76b'
        : n.method === 'qr'
          ? '#6ee7b7'
          : '#f5d89a';

    const fill = isRoot ? '#2a2216' : '#161c2a';
    const shortName = (n.name || 'Anonim').slice(0, 12);

    svgHtml += `
      <g class="node-group" data-node-id="${esc(n.id)}" transform="translate(${n.x}, ${n.y})">
        ${isRoot ? '<circle r="31" fill="rgba(244,199,107,0.14)" />' : ''}
        <circle class="node-ring" r="24" fill="${fill}" stroke="${stroke}" stroke-width="${isSelected ? 3 : 2}" />
        <text y="-2" text-anchor="middle" fill="#fff4d6" font-size="10.5" font-weight="600">${esc(shortName)}</text>
        <text y="11" text-anchor="middle" fill="rgba(246,241,231,0.55)" font-size="8.5">${esc(n.id)}</text>
        ${n.online ? '<circle class="node-online-dot" cx="17" cy="-17" r="5" fill="#6ee7b7" stroke="#0b0e14" stroke-width="2" />' : ''}
      </g>
    `;
  }

  treeSvg.innerHTML = svgHtml;

  treeSvg.querySelectorAll('.node-group').forEach((g) => {
    g.addEventListener('click', () => {
      const id = g.dataset.nodeId;
      const found = graph.nodes.find((x) => x.id === id);
      if (found) renderInspector(found);
    });
  });

  if (selectedNodeId) {
    const updated = graph.nodes.find((x) => x.id === selectedNodeId);
    if (updated) renderInspector(updated);
  } else if (graph.nodes.length > 0) {
    renderInspector(graph.nodes[0]);
  }
}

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

    if (msg.type === 'admin_graph_update') {
      authView.hidden = true;
      dashView.hidden = false;
      authErr.hidden = true;
      if (msg.rootMemberToken) {
        btnEnterRoot.href = `/?rootToken=${encodeURIComponent(msg.rootMemberToken)}`;
      }
      if (msg.announcement && announcementInput) {
        announcementInput.value = msg.announcement.text || '';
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
    connectAdminWs();
  } catch (err) {
    authErr.textContent = err.message || 'Nieprawidłowy PIN.';
    authErr.hidden = false;
  }
});

btnLogout.addEventListener('click', () => {
  localStorage.removeItem(ADMIN_TOKEN_STORAGE);
  if (ws) ws.close();
  dashView.hidden = true;
  authView.hidden = false;
  pinInput.value = '';
});

if (adminToken()) {
  connectAdminWs();
}

// ==================== ADMIN ANNOUNCEMENT COMPOSER ====================
const announcementForm = $('admin-announcement-form');
const announcementInput = $('admin-announcement-input');
const btnClearAnnouncement = $('btn-clear-announcement');
const announcementStatus = $('admin-announcement-status');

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
    announcementStatus.textContent = data.text
      ? 'Komunikat wyświetlony u wszystkich kolędników.'
      : 'Komunikat ukryty.';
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
    } catch (err) {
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
