// Admin "Kolędowanie" tab (G4): schedule, schedule-ahead lead, colour check (admin only), conductor owner QR, reclaim.
import { renderQrSvg } from './qr.js';
import { t, setLabelOverrides } from './labels.js';
import { setAdminDirty, notifyAdminSaved } from './admin-autoupdate.js';
import { CAROLS, buildSongTimeline } from './carols.js';
import { previewAt, nextChangeMs, createConfirmTap } from './admin-preview.js';

const MEMBER_STORAGE_KEY = 'carmen_member_token_v1'; // sync.js MEMBER_STORAGE_KEY

// BRIEF revision 23:37: in scale mode phones poll every 10-15 s, so a start is >= 30 s ahead.
const LEAD_PRESETS = [
  { ms: 3500, label: '3,5 s', hint: 'próba, mała grupa' },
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
      @media (max-width: 900px) { .ss-grid { grid-template-columns: minmax(0, 1fr); } }
      .ss-card { min-width: 0; }
      .ss-card select { max-width: 100%; }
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
      .ss-home-row { display: flex; gap: 10px; align-items: center; justify-content: space-between; }
      .ss-home-text { min-width: 0; font-size: 0.95rem; line-height: 1.4; overflow-wrap: anywhere; }
      .ss-home-end { flex: none; min-height: 56px; }
      .ss-home-end.confirm { border-color: var(--gold); color: var(--gold-bright); }
      .ss-status b { color: var(--text); font-weight: 600; }
      .ss-msg { font-size: 0.82rem; min-height: 1.2em; color: var(--emerald); }
      .ss-msg.err { color: #fca5a5; }
      .ss-qr { width: 220px; height: 220px; background: #0b0e14; border-radius: 12px; padding: 8px; }
      .ss-qr svg { width: 100%; height: 100%; }
      .ss-wide { grid-column: 1 / -1; }
      .pv-head { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
      .pv-title { font-weight: 600; color: var(--text); }
      /* Fixed height: title on its own line, chip + verse on the next, so „Przejmij prowadzenie” below never moves
         when a song starts or a lyric wraps. Tighter on a phone so the button stays above the fold at 360×640. */
      .pv-title { flex-basis: 100%; }
      .pv-head { min-height: 3.6em; align-content: flex-start; row-gap: 4px; }
      @media (max-width: 699px) {
        .ss-grid { gap: 10px; }
        .ss-card { padding: 12px; gap: 6px; }
        #pv-heading { font-size: 1.05rem; margin: 0; }
      }
      .pv-chip { font-size: 0.78rem; padding: 2px 10px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
      .pv-chip[data-chip='playing'] { border-color: var(--emerald); color: var(--emerald); }
      .pv-chip[data-chip='countdown'] { border-color: var(--gold); color: var(--gold-bright); }
      .pv-line { font-size: 1.15rem; line-height: 1.5; min-height: 3em; color: var(--muted); } /* two lines kept, so the button below never moves when a lyric wraps */
      .pv-line .on { color: var(--gold-bright); font-weight: 700; }
      .pv-line .sung { color: var(--text); }
      .ss-take { min-height: 56px; width: 100%; max-width: 420px; font-size: 1rem; }
      .ss-take.confirm { background: #b91c1c; border-color: #f87171; color: #fff; }
      .ss-take:disabled { opacity: 0.5; cursor: default; }
    </style>
    <div class="ss-grid">
      <div class="ss-card ss-wide" id="ss-preview">
        <h3 id="pv-heading"></h3>
        <div class="pv-head"><span class="pv-title" id="pv-title">—</span><span class="pv-chip" id="pv-chip" hidden></span><span class="ss-status" id="pv-verse"></span></div>
        <div class="pv-line" id="pv-line" aria-live="off"></div>
      </div>
      <div class="ss-card ss-wide">
        <div class="ss-status" id="ss-take-now"></div>
        <button type="button" class="ss-btn primary ss-take" id="ss-take"></button>
        <div class="ss-status" id="ss-take-hint"></div>
        <div class="ss-msg" id="ss-take-msg" role="status"></div>
      </div>
      <div class="ss-card ss-wide" id="ss-live-card">
        <div class="ss-status" id="ss-live-now"></div>
        <button type="button" class="ss-btn primary ss-take" id="ss-live"></button>
        <div class="ss-msg" id="ss-live-msg" role="status"></div>
      </div>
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
        <div class="ss-status" id="ss-reclaim-hint"></div>
        <div id="ss-owner-qr" hidden>
          <div class="ss-qr" id="ss-qr"></div>
          <div class="ss-status" id="ss-qr-exp"></div>
        </div>
        <div class="ss-msg" id="ss-owner-msg" role="status"></div>
      </div>
    </div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  let leadMs = 3500;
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

  // ---- Podgląd (ADMIN 0.17.5 §2): the singer's playhead on the admin_session state; one timer per word edge. ----
  const pv = { state: null, timeline: null, carol: null, songId: null, offset: 0, timer: 0, visible: true, pack: null };
  const serverNow = () => Date.now() + pv.offset;
  async function measureClock() {
    let best = Infinity;
    for (let i = 0; i < 3; i += 1) {
      try {
        const t0 = Date.now();
        const cfg = await fetch('/api/config', { cache: 'no-store' }).then((r) => r.json());
        const t1 = Date.now();
        if (t1 - t0 < best && Number.isFinite(cfg.serverTime)) {
          best = t1 - t0;
          pv.offset = cfg.serverTime - (t0 + t1) / 2;
        }
      } catch {
        /* keep the offset from admin_session */
      }
    }
    drawPreview();
  }
  async function carolFor(id) {
    const timed = CAROLS.find((c) => c.id === id);
    if (timed) return timed;
    try {
      if (!pv.pack) {
        const meta = await (await fetch('/data/pack-meta.json')).json();
        const [list, timing] = await Promise.all([fetch(meta.url).then((r) => r.json()), import('./carol-timing.js')]);
        pv.pack = { list: Array.isArray(list) ? list : [], synth: timing.synthesizeTimedCarol };
      }
      const raw = pv.pack.list.find((c) => c && c.id === id);
      return raw ? pv.pack.synth(raw) : null;
    } catch {
      return null;
    }
  }
  async function setPreviewState(v) {
    if (Number.isFinite(v.serverTime) && !pv.state) pv.offset = v.serverTime - Date.now();
    pv.state = v.state || null;
    const id = pv.state?.songId || null;
    if (id !== pv.songId) {
      pv.songId = id;
      pv.carol = null;
      pv.timeline = null;
      const carol = id ? await carolFor(id) : null;
      if (pv.songId !== id) return; // a newer song arrived meanwhile
      pv.carol = carol;
      pv.timeline = carol ? buildSongTimeline(carol) : null;
    }
    drawPreview();
  }
  function drawPreview() {
    clearTimeout(pv.timer);
    if (!pv.visible || document.hidden) return;
    const now = serverNow();
    if (!liveNow()) {
      // Not active: singers are on the Gospel screen, whatever carol the conductor has ready.
      $('pv-title').textContent = t('admin.preview.gospel');
      $('pv-chip').hidden = true;
      $('pv-verse').textContent = '';
      $('pv-line').textContent = '';
      $('pv-line').dataset.line = '-1';
      $('pv-line').dataset.word = '-1';
      return;
    }
    const p = previewAt(pv.timeline, pv.state, now);
    $('pv-title').textContent = pv.carol?.title || '—';
    const chip = $('pv-chip');
    chip.hidden = p.chip === 'idle';
    chip.dataset.chip = p.chip;
    chip.textContent =
      p.chip === 'countdown' ? t('admin.preview.countdown', { s: p.seconds }) : p.chip === 'playing' ? t('admin.preview.playing') : t('admin.preview.paused');
    $('pv-verse').textContent = p.chip === 'idle' || !p.verses ? '' : t('admin.preview.verse', { n: p.verse, of: p.verses });
    const lineEl = $('pv-line');
    const line = pv.timeline?.flatLines?.[p.lineIdx];
    if (p.chip === 'idle' || !line) {
      lineEl.textContent = t('admin.preview.idle');
    } else {
      lineEl.replaceChildren(
        ...line.words.flatMap((w, i) => {
          const span = document.createElement('span');
          span.textContent = w.text;
          if (i === p.wordIdx) span.className = 'on';
          else if (p.chip === 'playing' && p.wordIdx >= 0 && i < p.wordIdx) span.className = 'sung';
          return i ? [' ', span] : [span];
        })
      );
    }
    lineEl.dataset.line = String(p.lineIdx);
    lineEl.dataset.word = String(p.wordIdx);
    const next = nextChangeMs(pv.timeline, pv.state, now);
    if (next < Infinity) pv.timer = setTimeout(drawPreview, Math.max(4, next - now + 2));
  }
  // Stopped while the tab is hidden (another admin tab, display:none) or the page is in the background.
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      pv.visible = entries.some((e) => e.isIntersecting);
      drawPreview();
    }).observe($('ss-preview'));
  }
  document.addEventListener('visibilitychange', drawPreview);

  // ---- Przejmij prowadzenie (ADMIN 0.17.5 §1 + owner 13:08 second-tap confirm) ----
  const confirmTap = createConfirmTap({ windowMs: 3000, guardMs: 300 });
  let takeBusy = false;
  let takeWsOpen = true;
  let disarmTimer = 0;
  function drawTake() {
    const b = $('ss-take');
    b.textContent = confirmTap.armed ? t('admin.takeover.confirm') : t('admin.takeover');
    b.classList.toggle('confirm', confirmTap.armed);
    b.disabled = takeBusy || !takeWsOpen;
    $('ss-take-hint').textContent = t('admin.takeover.hint');
    if (!takeWsOpen) say('ss-take-msg', t('admin.takeover.offline'), true);
    else if ($('ss-take-msg').textContent === t('admin.takeover.offline')) say('ss-take-msg', '');
  }
  $('ss-take').addEventListener('click', async () => {
    const r = confirmTap.tap(performance.now());
    if (r === 'ignore') return;
    clearTimeout(disarmTimer);
    if (r === 'arm') {
      disarmTimer = setTimeout(() => {
        confirmTap.reset();
        drawTake();
      }, 3000);
      drawTake();
      return;
    }
    takeBusy = true;
    drawTake();
    say('ss-take-msg', '');
    try {
      const tk = await api('/api/admin/takeover', 'POST', {});
      try {
        // Identity: keep this device's own member token; only a device without one signs in as root.
        if (!localStorage.getItem(MEMBER_STORAGE_KEY) && tk.rootMemberToken) localStorage.setItem(MEMBER_STORAGE_KEY, tk.rootMemberToken);
      } catch {
        /* private mode: the conductor screen asks for a name */
      }
      try {
        sessionStorage.removeItem('cantare_view_singer_v1'); // a takeover lands on the conductor controls
      } catch {
        /* private mode */
      }
      location.assign(tk.path); // same tab: Back returns here
    } catch (e) {
      takeBusy = false;
      drawTake();
      say('ss-take-msg', e.message, true);
    }
  });
  window.addEventListener('cantare:admin-ws', (e) => {
    takeWsOpen = Boolean(e.detail?.open);
    if (!takeWsOpen) {
      clearTimeout(disarmTimer);
      confirmTap.reset();
    }
    drawTake();
  });
  window.addEventListener('pageshow', (e) => {
    // Back from the conductor screen (bfcache): the button works again.
    if (e.persisted) {
      takeBusy = false;
      confirmTap.reset();
      drawTake();
    }
  });

  // ---- „Aktywuj kolędowanie” / „Zakończ kolędowanie” (team/GOSPEL.md §2): one button under „Przejmij”, the same
  // second-tap confirm. It writes the schedule one lead ahead; this page flips its own text at that moment. ----
  const liveTap = createConfirmTap({ windowMs: 3000, guardMs: 300 });
  let liveSchedule = null;
  let liveBusy = false;
  let liveDisarm = 0;
  let liveFlip = 0;
  const liveNow = () => {
    const sch = liveSchedule;
    if (!sch) return true;
    const now = serverNow();
    return !(sch.startAt && now < sch.startAt) && !(sch.endAt && now >= sch.endAt);
  };
  function drawLive() {
    const live = liveNow();
    $('ss-live-now').textContent = t(live ? 'admin.live.on' : 'admin.live.off');
    const b = $('ss-live');
    b.textContent = liveTap.armed ? t('admin.takeover.confirm') : t(live ? 'admin.live.end' : 'admin.live.activate');
    b.classList.toggle('confirm', liveTap.armed);
    b.dataset.live = live ? '1' : '0';
    b.disabled = liveBusy || !takeWsOpen;
    // re-draw at the moment the schedule flips (activate/end land one lead from the press)
    clearTimeout(liveFlip);
    const sch = liveSchedule;
    const now = serverNow();
    const next = sch ? [sch.startAt, sch.endAt].filter((x) => x && x > now).sort((a, b2) => a - b2)[0] : 0;
    if (next) {
      liveFlip = setTimeout(() => {
        drawLive();
        drawPreview();
      }, Math.min(next - now + 30, 0x7fffffff));
    }
  }
  $('ss-live').addEventListener('click', async () => {
    const r = liveTap.tap(performance.now());
    if (r === 'ignore') return;
    clearTimeout(liveDisarm);
    if (r === 'arm') {
      liveDisarm = setTimeout(() => {
        liveTap.reset();
        drawLive();
      }, 3000);
      drawLive();
      return;
    }
    liveBusy = true;
    drawLive();
    say('ss-live-msg', '');
    try {
      const v = await api('/api/admin/session', 'POST', { action: $('ss-live').dataset.live === '1' ? 'end' : 'activate' });
      liveSchedule = v.schedule;
    } catch (e) {
      say('ss-live-msg', e.message, true);
    }
    liveBusy = false;
    drawLive();
  });
  window.addEventListener('cantare:admin-ws', () => drawLive());

  function render(v) {
    if (!v || !v.schedule) return;
    liveSchedule = v.schedule;
    drawLive();
    $('pv-heading').textContent = t('admin.preview.title');
    $('ss-reclaim-hint').textContent = t('admin.reclaim.hint');
    $('ss-take-now').textContent = v.holderConnected ? t('admin.takeover.now', { name: v.holderName || 'Anonim' }) : t('admin.holder.none');
    drawTake();
    setPreviewState(v);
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
  measureClock();

  // Playlist card (team/PLAYLIST.md §4): last in the grid, below „Prowadzący”, so nothing above it ever moves.
  const plHost = document.createElement('div');
  plHost.className = 'ss-card ss-wide';
  plHost.id = 'ss-playlist';
  root.querySelector('.ss-grid').appendChild(plHost);
  import('./admin-playlist.js').then((m) => m.mountPlaylistAdmin(plHost, { getAuthHeaders, onUnauthorized })).catch(() => {});

  // Kolędowania domowe (0.18.0, team/LEAD.md §0): who leads, how many people, which carol; „Zakończ” with the same
  // second-tap confirm. The card is the last one and is hidden while there are none, so nothing above it moves.
  const homesHost = document.createElement('div');
  homesHost.className = 'ss-card ss-wide';
  homesHost.id = 'ss-homes';
  homesHost.hidden = true;
  root.querySelector('.ss-grid').appendChild(homesHost);
  const homeTaps = new Map(); // code -> confirm state
  let homesList = [];
  function drawHomes() {
    homesHost.hidden = homesList.length === 0;
    homesHost.textContent = '';
    if (!homesList.length) return;
    const h = document.createElement('h3');
    h.textContent = t('admin.homes.title');
    homesHost.appendChild(h);
    for (const home of homesList) {
      const row = document.createElement('div');
      row.className = 'ss-home-row';
      const text = document.createElement('span');
      text.className = 'ss-home-text';
      text.textContent = t('admin.homes.row', { name: home.leaderName, n: home.people, song: home.songTitle || '—' }) + (home.playing ? ' ▶' : '');
      const tapState = homeTaps.get(home.code) || createConfirmTap({ windowMs: 3000, guardMs: 300 });
      homeTaps.set(home.code, tapState);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ss-btn ss-home-end';
      b.textContent = tapState.armed ? t('admin.takeover.confirm') : t('admin.homes.end');
      b.classList.toggle('confirm', tapState.armed);
      b.addEventListener('click', async () => {
        const r = tapState.tap(Date.now());
        if (r === 'ignore') return;
        if (r === 'arm') {
          drawHomes();
          setTimeout(() => {
            tapState.reset();
            drawHomes();
          }, 3050);
          return;
        }
        try {
          const res = await fetch('/api/admin/home/end', { method: 'POST', headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ code: home.code }) });
          if (res.status === 401) return onUnauthorized?.();
          const data = await res.json();
          if (Array.isArray(data.homes)) homesList = data.homes;
        } catch {
          /* the list stays; the admin can tap again */
        }
        drawHomes();
      });
      row.append(text, b);
      homesHost.appendChild(row);
    }
  }
  window.addEventListener('cantare:admin-homes', (e) => {
    homesList = Array.isArray(e.detail?.homes) ? e.detail.homes : [];
    drawHomes();
  });
  fetch('/api/admin/homes', { headers: getAuthHeaders(), cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && Array.isArray(d.homes)) {
        homesList = d.homes;
        drawHomes();
      }
    })
    .catch(() => {});
  return { refresh };
}
