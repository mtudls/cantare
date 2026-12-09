// Admin "Kolędowanie" tab (G4): schedule, schedule-ahead lead, colour check (admin only), conductor owner QR, reclaim.
import { renderQrSvg } from './qr.js';
import { t, setLabelOverrides } from './labels.js';
import { setAdminDirty, notifyAdminSaved } from './admin-autoupdate.js';

// BRIEF revision 23:37: in scale mode phones poll every 10-15 s, so a start is >= 30 s ahead.
const LEAD_PRESETS = [
  { ms: 2500, label: '2,5 s', hint: 'próba, mała grupa' },
  { ms: 30000, label: '30 s', hint: 'Orszak, zwykłe LTE' },
  { ms: 45000, label: '45 s', hint: 'tłok w sieci' },
  { ms: 60000, label: '60 s', hint: 'przeciążone nadajniki' },
];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// datetime-local <-> epoch ms, in the laptop's local time zone (Warsaw).
function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fromLocalInput(v) {
  if (!v) return null;
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * @param {HTMLElement} root
 * @param {{getAuthHeaders:(extra?:object)=>object, onUnauthorized?:()=>void}} opts
 */
export function mountSessionAdmin(root, { getAuthHeaders, onUnauthorized } = {}) {
  if (!root || root.dataset.mounted === '1') return null;
  root.dataset.mounted = '1';
  root.innerHTML = `
    <style>
      .ss-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
      @media (max-width: 900px) { .ss-grid { grid-template-columns: 1fr; } }
      .ss-card { border: 1px solid var(--border); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
      .ss-card h3 { margin: 0; font-family: 'Cormorant Garamond', serif; font-size: 1.3rem; color: var(--gold-bright); }
      .ss-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
      .ss-card label { display: flex; flex-direction: column; gap: 4px; font-size: 0.8rem; color: var(--muted); }
      .ss-card input[type='datetime-local'], .ss-card input[type='number'] {
        min-height: 44px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border);
        background: rgba(0,0,0,0.25); color: var(--text); font: inherit; }
      .ss-btn { min-height: 44px; padding: 0 16px; border-radius: 12px; border: 1px solid var(--border);
        background: transparent; color: var(--text); font: inherit; cursor: pointer; }
      .ss-btn.primary { background: var(--gold); color: #1b1408; border-color: var(--gold); font-weight: 600; }
      .ss-btn.danger { border-color: #f87171; color: #fecaca; }
      .ss-btn[aria-pressed='true'] { border-color: var(--gold); color: var(--gold-bright); background: rgba(244,199,107,0.12); }
      .ss-btn small { display: block; font-size: 0.7rem; color: var(--muted); }
      .ss-status { font-size: 0.86rem; color: var(--muted); line-height: 1.5; }
      .ss-status b { color: var(--text); font-weight: 600; }
      .ss-msg { font-size: 0.82rem; min-height: 1.2em; color: var(--emerald); }
      .ss-msg.err { color: #fca5a5; }
      .ss-qr { width: 220px; height: 220px; background: #0b0e14; border-radius: 12px; padding: 8px; }
      .ss-qr svg { width: 100%; height: 100%; }
    </style>
    <div class="ss-grid">
      <div class="ss-card">
        <h3>Stan</h3>
        <div class="ss-status" id="ss-status">Ładuję…</div>
      </div>
      <div class="ss-card">
        <h3>Czas kolędowania</h3>
        <div class="ss-row">
          <label>Początek<input type="datetime-local" id="ss-start" /></label>
          <label>Koniec<input type="datetime-local" id="ss-end" /></label>
        </div>
        <div class="ss-status">Puste pola = kolędowanie trwa cały czas.</div>
        <div><span class="ss-status">Wyprzedzenie startu (wszystkie telefony startują razem):</span></div>
        <div class="ss-row" id="ss-leads">
          ${LEAD_PRESETS.map((p) => `<button type="button" class="ss-btn" data-lead="${p.ms}" aria-pressed="false">${p.label}<small>${p.hint}</small></button>`).join('')}
          <label>Inne (s)<input type="number" id="ss-lead-custom" min="1" max="60" step="0.5" style="width:90px" /></label>
        </div>
        <label>Synchronizacja telefonów
          <select id="ss-sync" style="min-height:44px;border-radius:10px;border:1px solid var(--border);background:rgba(0,0,0,0.25);color:var(--text);font:inherit;padding:0 8px">
            <option value="ws">Na żywo (WebSocket) — mała grupa</option>
            <option value="hybrid">Mieszany — do 300 telefonów na żywo, reszta sygnał co 10–15 s</option>
            <option value="cue">Orszak — wszyscy sygnał co 10–15 s (CDN)</option>
          </select>
        </label>
        <div class="ss-status">W trybie „Mieszany” i „Orszak” telefony pytają o sygnał co 10–15 s, więc start jest zawsze co najmniej 30 s naprzód. Tryb Dyrygent (stukanie wers po wersie) działa tylko na żywo w małej grupie — przy Orszaku prowadź „Z rytmem”.</div>
        <div class="ss-row"><button type="button" class="ss-btn primary" id="ss-save">Zapisz</button></div>
        <div class="ss-msg" id="ss-save-msg" role="status"></div>
      </div>
      <div class="ss-card">
        <h3>Test kolorów (Orszak)</h3>
        <div class="ss-status">Wszystkie telefony: 3 s czerwony → 3 s zielony → 3 s niebieski. Start po czasie wyprzedzenia.</div>
        <div class="ss-row">
          <button type="button" class="ss-btn primary" id="ss-color">Uruchom test kolorów</button>
          <button type="button" class="ss-btn" id="ss-color-stop">Zatrzymaj</button>
        </div>
        <div class="ss-msg" id="ss-color-msg" role="status"></div>
      </div>
      <div class="ss-card">
        <h3>Prowadzący</h3>
        <div class="ss-status">Zeskanuj ten kod telefonem, który ma prowadzić kolędowanie. Kod działa 10 minut i tylko raz.</div>
        <div class="ss-row">
          <button type="button" class="ss-btn primary" id="ss-owner">Pokaż kod „Ustaw prowadzącego”</button>
          <button type="button" class="ss-btn danger" id="ss-reclaim">Odbierz prowadzenie</button>
        </div>
        <div id="ss-owner-qr" hidden>
          <div class="ss-qr" id="ss-qr"></div>
          <div class="ss-status" id="ss-qr-exp"></div>
        </div>
        <div class="ss-msg" id="ss-owner-msg" role="status"></div>
      </div>
    </div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  let leadMs = 2500;
  let qrTimer = null;
  let savedSchedule = null;
  let sessionDirty = false;

  function syncSessionDirty() {
    if (!savedSchedule) return;
    const dirty =
      $('ss-start').value !== toLocalInput(savedSchedule.startAt) ||
      $('ss-end').value !== toLocalInput(savedSchedule.endAt) ||
      leadMs !== savedSchedule.leadMs ||
      (savedSchedule.syncMode && $('ss-sync').value !== savedSchedule.syncMode);
    sessionDirty = dirty;
    setAdminDirty('session', dirty);
  }

  async function api(path, method = 'GET', body) {
    const res = await fetch(path, {
      method,
      headers: getAuthHeaders(body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) {
      onUnauthorized?.();
      throw new Error('Sesja administratora wygasła.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || data.error || `Błąd ${res.status}`);
    return data;
  }

  function say(id, text, err = false) {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('err', err);
  }

  function markLead(ms) {
    leadMs = ms;
    for (const b of root.querySelectorAll('[data-lead]')) b.setAttribute('aria-pressed', String(Number(b.dataset.lead) === ms));
    const preset = LEAD_PRESETS.some((p) => p.ms === ms);
    $('ss-lead-custom').value = preset ? '' : String(ms / 1000);
  }

  function render(v) {
    if (!v || !v.schedule) return;
    const sch = v.schedule;
    const st = v.state || {};
    const holder =
      v.holder === 'borrower'
        ? v.holderConnected
          ? 'pożyczone (prowadzi inna osoba)'
          : 'pożyczone, telefon rozłączony'
        : v.holderConnected
          ? 'prowadzący (właściciel)'
          : t('admin.holder.none');
    const when = (ms) => (ms ? new Date(ms).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '—');
    $('ss-status').innerHTML = `
      Kolędowanie: <b>${sch.live ? 'trwa' : 'poza czasem'}</b><br />
      Od <b>${esc(when(sch.startAt))}</b> do <b>${esc(when(sch.endAt))}</b><br />
      Prowadzenie: <b>${esc(holder)}</b><br />
      Połączonych telefonów: <b>${Number(v.participantCount) || 0}</b><br />
      Kolęda: <b>${esc(st.songId || '—')}</b>, ${st.isPlaying ? '<b>gra</b>' : 'pauza'}<br />
      Wyprzedzenie: <b>${((sch.effectiveLeadMs || sch.leadMs) / 1000).toLocaleString('pl-PL')} s</b>${
        sch.effectiveLeadMs && sch.effectiveLeadMs !== sch.leadMs ? ' (minimum przy dużej skali)' : ''
      }`;
    savedSchedule = { startAt: sch.startAt, endAt: sch.endAt, leadMs: sch.leadMs, syncMode: sch.syncMode };
    if (!sessionDirty) {
      if (document.activeElement !== $('ss-start')) $('ss-start').value = toLocalInput(sch.startAt);
      if (document.activeElement !== $('ss-end')) $('ss-end').value = toLocalInput(sch.endAt);
      if (document.activeElement !== $('ss-lead-custom')) markLead(sch.leadMs);
    }
    // hybrid/cue only when the server has a polling client enabled (CANTARE_ENABLE_CUE=1).
    for (const opt of $('ss-sync').options) {
      if (opt.value !== 'ws') opt.disabled = !sch.cueEnabled;
    }
    if (!sessionDirty && sch.syncMode && document.activeElement !== $('ss-sync')) $('ss-sync').value = sch.syncMode;
  }

  async function refresh() {
    try {
      // Admin-edited labels (Etykiety tab) apply here too; a failure just leaves the defaults.
      const cfg = await fetch('/api/config').then((r) => r.json()).catch(() => null);
      if (cfg?.labels) setLabelOverrides(cfg.labels);
      render(await api('/api/admin/session'));
    } catch (e) {
      $('ss-status').textContent = e.message;
    }
  }

  root.querySelectorAll('[data-lead]').forEach((b) =>
    b.addEventListener('click', () => {
      markLead(Number(b.dataset.lead));
      syncSessionDirty();
    })
  );
  $('ss-start').addEventListener('input', syncSessionDirty);
  $('ss-end').addEventListener('input', syncSessionDirty);
  $('ss-sync').addEventListener('change', syncSessionDirty);
  $('ss-lead-custom').addEventListener('input', (e) => {
    const s = Number(e.target.value);
    if (Number.isFinite(s) && s >= 1 && s <= 60) {
      leadMs = Math.round(s * 1000);
      for (const b of root.querySelectorAll('[data-lead]')) b.setAttribute('aria-pressed', 'false');
    }
    syncSessionDirty();
  });

  $('ss-save').addEventListener('click', async () => {
    say('ss-save-msg', '');
    try {
      const v = await api('/api/admin/session', 'POST', {
        startAt: fromLocalInput($('ss-start').value),
        endAt: fromLocalInput($('ss-end').value),
        leadMs,
        syncMode: $('ss-sync').value,
      });
      sessionDirty = false;
      render(v);
      say('ss-save-msg', 'Zapisano. Telefony dostały nowy czas.');
      notifyAdminSaved('session');
    } catch (e) {
      say('ss-save-msg', e.message, true);
    }
  });

  $('ss-color').addEventListener('click', async () => {
    try {
      const r = await api('/api/admin/color-check', 'POST', {});
      const inS = Math.max(0, Math.round((r.colorCheckStartMs - r.serverTime) / 100) / 10);
      say('ss-color-msg', `Start za ${inS.toLocaleString('pl-PL')} s na wszystkich telefonach.`);
    } catch (e) {
      say('ss-color-msg', e.message, true);
    }
  });
  $('ss-color-stop').addEventListener('click', async () => {
    try {
      await api('/api/admin/color-check', 'POST', { stop: true });
      say('ss-color-msg', 'Zatrzymano.');
    } catch (e) {
      say('ss-color-msg', e.message, true);
    }
  });

  $('ss-owner').addEventListener('click', async () => {
    say('ss-owner-msg', '');
    try {
      const t = await api('/api/admin/owner-ticket', 'POST', {});
      const url = `${location.origin}${t.path}`;
      $('ss-qr').innerHTML = renderQrSvg(url, { fg: '#f6f1e7', label: 'Ustaw prowadzącego' });
      $('ss-owner-qr').hidden = false;
      clearInterval(qrTimer);
      const tick = () => {
        const left = Math.max(0, Math.round((t.expiresAt - Date.now()) / 1000));
        $('ss-qr-exp').textContent = left > 0 ? `Ważny jeszcze ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Kod wygasł — pokaż nowy.';
        if (left <= 0) {
          clearInterval(qrTimer);
          $('ss-owner-qr').hidden = true;
        }
      };
      tick();
      qrTimer = setInterval(tick, 1000);
    } catch (e) {
      say('ss-owner-msg', e.message, true);
    }
  });

  $('ss-reclaim').addEventListener('click', async () => {
    try {
      render(await api('/api/admin/reclaim', 'POST', {}));
      say('ss-owner-msg', t('admin.reclaim.done'));
    } catch (e) {
      say('ss-owner-msg', e.message, true);
    }
  });

  // Live updates pushed over the admin WebSocket (admin.js re-dispatches `admin_session`).
  window.addEventListener('cantare:admin-session', (e) => render(e.detail));
  refresh();
  return { refresh };
}
