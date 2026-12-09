// Cantare Admin — Laptop Carols Manager (C4) + Lazy Browser OCR via tesseract.js@5 (C5, D16)
// Loaded lazily ONLY on /admin. Never imported by the singer bundle or Service Worker.

import { t } from './labels.js';
import { setAdminDirty, notifyAdminSaved } from './admin-autoupdate.js';

const ADMIN_TOKEN_STORAGE = 'cantare_admin_token_v1';
const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';

let tesseractModPromise = null;
function loadTesseract() {
  if (!tesseractModPromise) {
    tesseractModPromise = import(/* @vite-ignore */ TESSERACT_CDN).catch((err) => {
      tesseractModPromise = null;
      throw err;
    });
  }
  return tesseractModPromise;
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Clean raw OCR output into editable title + verses text (preserving blank-line stanza breaks).
 */
export function normalizeOcrText(raw) {
  const cleaned = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n') // after trimming, so a line of spaces does not leave an extra blank line
    .trim();
  return cleaned;
}

function injectStyles() {
  if (document.getElementById('admin-carols-css')) return;
  const style = document.createElement('style');
  style.id = 'admin-carols-css';
  style.textContent = `
    .cp-wrap { background: var(--panel, #131823); border: 1px solid var(--border, rgba(244,199,107,0.16)); border-radius: 18px; padding: 18px; }
    .cp-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
    .cp-head h2 { margin: 0; font-family: 'Cormorant Garamond', Georgia, serif; font-size: 1.5rem; color: var(--gold-bright, #fff4d6); }
    .cp-meta { font-size: 0.78rem; color: var(--muted, rgba(246,241,231,0.58)); }
    .cp-grid { display: grid; grid-template-columns: minmax(320px, 1.05fr) minmax(360px, 1fr); gap: 18px; align-items: start; }
    @media (max-width: 960px) { .cp-grid { grid-template-columns: minmax(0, 1fr); } }
    /* REQ-photo: on a phone the editor (photo, draft, verses) comes first, with glove-sized targets. */
    @media (max-width: 699px) {
      .cp-wrap { padding: 12px; }
      .cp-editor { order: -1; padding: 10px; }
      .cp-ocr-laptop { display: none !important; }
      .cp-editor .btn, .cp-sm-btn { min-height: 56px; }
    }
    @media (min-width: 700px) { .cp-editor .cp-ocr-phone { display: none !important; } }
    .cp-editor .cp-ocr-phone { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 64px; width: 100%; margin: 0; border-radius: 14px; background: var(--gold, #f4c76b); color: #1b1408; font-weight: 700; font-size: 1.05rem; cursor: pointer; }
    .cp-verse { border: 1px solid rgba(246,241,231,0.1); border-radius: 12px; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
    .cp-verse.off textarea { opacity: 0.45; }
    .cp-verse-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.8rem; color: var(--muted); }
    .cp-verse-toggle { min-height: 56px; min-width: 132px; border-radius: 12px; border: 1px solid var(--emerald, #6ee7b7); background: rgba(110,231,183,0.12); color: var(--emerald, #6ee7b7); font: inherit; font-weight: 600; cursor: pointer; }
    .cp-verse-toggle[aria-pressed='false'] { border-color: rgba(246,241,231,0.2); background: transparent; color: var(--muted); }
    .cp-verse textarea { min-height: 120px; font-size: 1rem; }
    .cp-editor-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .cp-editor-actions .btn { flex: 1 1 140px; min-height: 48px; }
    .cp-toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
    .cp-toolbar .input { margin-bottom: 0; flex: 1; min-width: 180px; height: 38px; font-size: 0.86rem; }
    .cp-filters { display: flex; gap: 6px; flex-wrap: wrap; }
    .cp-chip { height: 32px; padding: 0 10px; border-radius: 999px; border: 1px solid rgba(246,241,231,0.16); background: transparent; color: var(--muted); font-size: 0.76rem; cursor: pointer; }
    .cp-chip.active { background: rgba(244,199,107,0.18); border-color: var(--gold, #f4c76b); color: var(--gold-bright, #fff4d6); }
    .cp-list { max-height: 520px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 4px; }
    .cp-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 12px; background: rgba(11,14,20,0.65); border: 1px solid rgba(246,241,231,0.07); }
    .cp-row.hidden-carol { opacity: 0.52; }
    .cp-row-info { min-width: 0; flex: 1; }
    .cp-row-title { font-size: 0.9rem; font-weight: 600; color: var(--text, #f6f1e7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cp-row-sub { font-size: 0.73rem; color: var(--muted); display: flex; gap: 8px; margin-top: 2px; }
    .cp-badge { padding: 1px 6px; border-radius: 6px; font-size: 0.68rem; border: 1px solid rgba(244,199,107,0.28); color: var(--gold); }
    .cp-badge-custom { border-color: rgba(110,231,183,0.4); color: var(--emerald, #6ee7b7); }
    .cp-row { min-height: 48px; box-sizing: border-box; flex-shrink: 0; }
    .cp-row-snip { font-size: 0.78rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 3px; }
    .cp-row mark { background: rgba(244,199,107,0.28); color: inherit; border-radius: 3px; padding: 0 1px; }
    .cp-more { padding: 10px; text-align: center; color: var(--muted); font-size: 0.8rem; }
    .cp-row-actions { display: flex; gap: 6px; flex-shrink: 0; }
    .cp-sm-btn { height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(246,241,231,0.14); background: rgba(246,241,231,0.06); color: var(--text); font-size: 0.75rem; cursor: pointer; }
    .cp-sm-btn:hover { border-color: var(--gold); }
    .cp-sm-btn.danger { color: #ff9b85; border-color: rgba(255,155,133,0.28); }
    .cp-editor { background: rgba(11,14,20,0.55); border: 1px solid rgba(246,241,231,0.08); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .cp-editor label { display: block; font-size: 0.76rem; color: var(--muted); margin-bottom: 4px; }
    .cp-textarea { width: 100%; min-height: 220px; border-radius: 12px; border: 1px solid var(--border, rgba(244,199,107,0.16)); background: #0b0e14; color: var(--text); padding: 10px 12px; font-family: inherit; font-size: 0.88rem; line-height: 1.5; resize: vertical; }
    .cp-ocr-box { border: 1px dashed rgba(244,199,107,0.34); border-radius: 12px; padding: 12px; background: rgba(244,199,107,0.04); display: flex; flex-direction: column; gap: 8px; }
    .cp-ocr-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .cp-progress { width: 100%; height: 6px; border-radius: 999px; background: rgba(246,241,231,0.1); overflow: hidden; }
    .cp-progress-bar { height: 100%; width: 0%; background: linear-gradient(90deg, #f6d17c, #6ee7b7); transition: width 0.2s ease; }
    .cp-status { font-size: 0.78rem; color: var(--muted); min-height: 1.1em; }
    .cp-status.err { color: #ff9b85; }
    .cp-status.ok { color: var(--emerald, #6ee7b7); }
  `;
  document.head.appendChild(style);
}

/** Split one verse text on blank lines (a pasted or OCR'd block may hold several verses). */
export function splitVerseText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * REQ-photo step 2: OCR text → draft. The first line is the title when it is short and more lines follow (and no
 * title was typed yet); the rest is split into verses on blank lines.
 */
export function ocrToDraft(raw, { hasTitle = false } = {}) {
  const text = normalizeOcrText(raw);
  if (!text) return { title: '', verses: [] };
  const lines = text.split('\n');
  if (!hasTitle && lines.length > 1 && lines[0].length <= 80 && lines[1] !== undefined) {
    return { title: lines[0], verses: splitVerseText(lines.slice(1).join('\n')) };
  }
  return { title: '', verses: splitVerseText(text) };
}

// The draft survives a reload or a phone call (REQ-photo step 2). Only on this admin device; the photo itself is never
// stored or uploaded (OCR runs in the browser).
export const DRAFT_KEY = 'cantare_carol_draft_v1';
export function saveDraft(storage, draft) {
  try {
    const empty = !draft.title.trim() && !draft.refrain.trim() && draft.verses.every((v) => !v.text.trim());
    if (empty) storage.removeItem(DRAFT_KEY);
    else storage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* private mode or full: the draft lives in the page only */
  }
}
export function loadDraft(storage) {
  try {
    const d = JSON.parse(storage.getItem(DRAFT_KEY) || 'null');
    if (!d || !Array.isArray(d.verses)) return null;
    return {
      editingId: typeof d.editingId === 'string' ? d.editingId : null,
      title: String(d.title || ''),
      refrain: String(d.refrain || ''),
      verses: d.verses.map((v) => ({ text: String(v?.text || ''), active: v?.active !== false })),
    };
  } catch {
    return null;
  }
}
export function clearDraft(storage) {
  try {
    storage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

export function mountCarolsAdmin(container, opts = {}) {
  const root = container || document.getElementById('carols-panel');
  if (!root || root.dataset.carolsMounted === '1') return null;
  root.dataset.carolsMounted = '1';
  injectStyles();

  const getHeaders =
    opts.getAuthHeaders ||
    ((extra = {}) => {
      const token = localStorage.getItem(ADMIN_TOKEN_STORAGE) || '';
      return token ? { 'x-admin-token': token, ...extra } : { ...extra };
    });

  root.innerHTML = `
    <div class="cp-wrap">
      <div class="cp-head">
        <div>
          <h2>Śpiewnik kolęd (zarządzanie + OCR)</h2>
          <div class="cp-meta" id="cp-meta">Ładowanie katalogu…</div>
        </div>
        <button type="button" class="btn btn-gold" id="cp-btn-new" style="height:36px;font-size:0.82rem;">+ Nowa kolęda</button>
      </div>

      <div class="cp-grid">
        <div>
          <div class="cp-toolbar">
            <input type="search" id="cp-search" class="input" placeholder="${esc(t('songbook.search'))} (lub numer)" aria-label="${esc(t('songbook.search'))}" />
          </div>
          <div class="cp-filters" id="cp-filters" style="margin-bottom:10px;">
            <button type="button" class="cp-chip active" data-filter="active">Aktywne</button>
            <button type="button" class="cp-chip" data-filter="all">Wszystkie</button>
            <button type="button" class="cp-chip" data-filter="custom">Własne</button>
            <button type="button" class="cp-chip" data-filter="hidden">Ukryte</button>
          </div>
          <div class="cp-list" id="cp-list"></div>
        </div>

        <form class="cp-editor" id="cp-form" autocomplete="off">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong id="cp-editor-heading" style="color:var(--gold-bright);">Dodaj nową kolędę</strong>
            <span id="cp-editing-id" style="font-size:0.74rem;color:var(--muted);font-family:monospace;"></span>
          </div>

          <div class="cp-ocr-box" id="cp-ocr-drop">
            <label class="cp-ocr-phone">
              📷 Zrób zdjęcie tekstu
              <input type="file" id="cp-ocr-camera" accept="image/*" capture="environment" hidden />
            </label>
            <div class="cp-ocr-row cp-ocr-laptop">
              <label class="btn btn-gold" style="height:34px;font-size:0.8rem;margin:0;cursor:pointer;">
                📷 Skanuj ze zdjęcia (OCR · PL)
                <input type="file" id="cp-ocr-file" accept="image/*" hidden />
              </label>
              <span style="font-size:0.74rem;color:var(--muted);">lub wklej zrzut ekranu (Ctrl+V) / upuść zdjęcie</span>
            </div>
            <div class="cp-progress" id="cp-ocr-progress-wrap" hidden>
              <div class="cp-progress-bar" id="cp-ocr-progress-bar"></div>
            </div>
            <div class="cp-status" id="cp-ocr-status">Silnik OCR (tesseract.js, język polski) ładuje się dopiero po wybraniu zdjęcia.</div>
          </div>

          <div>
            <label for="cp-title">Tytuł kolędy</label>
            <input type="text" id="cp-title" class="input" maxlength="140" placeholder="Np. Gdy się Chrystus rodzi" required style="margin-bottom:0;height:40px;" />
          </div>

          <div>
            <label>Zwrotki (pusta linia dzieli zwrotkę; śpiewane są tylko aktywne)</label>
            <div id="cp-verse-list" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>

          <div>
            <label for="cp-refrain">Refren (opcjonalnie — wyróżniony dynamiką f)</label>
            <textarea id="cp-refrain" class="cp-textarea" style="min-height:64px;" placeholder="Opcjonalny refren…"></textarea>
          </div>

          <div class="cp-editor-actions">
            <button type="submit" class="btn btn-gold" id="cp-btn-save">Zapisz</button>
            <button type="button" class="btn btn-gold" id="cp-btn-save-playlist">Zapisz i dodaj do playlisty</button>
            <button type="button" class="btn btn-ghost" id="cp-btn-reset">Wyczyść</button>
          </div>
          <div class="cp-status" id="cp-save-status"></div>
        </form>
      </div>
    </div>
  `;

  const metaEl = root.querySelector('#cp-meta');
  const searchEl = root.querySelector('#cp-search');
  const filtersEl = root.querySelector('#cp-filters');
  const listEl = root.querySelector('#cp-list');
  const formEl = root.querySelector('#cp-form');
  const headingEl = root.querySelector('#cp-editor-heading');
  const editingIdEl = root.querySelector('#cp-editing-id');
  const titleEl = root.querySelector('#cp-title');
  const verseListEl = root.querySelector('#cp-verse-list');
  const ocrCameraEl = root.querySelector('#cp-ocr-camera');
  const btnSavePlaylist = root.querySelector('#cp-btn-save-playlist');
  const refrainEl = root.querySelector('#cp-refrain');
  const saveStatusEl = root.querySelector('#cp-save-status');
  const btnNew = root.querySelector('#cp-btn-new');
  const btnReset = root.querySelector('#cp-btn-reset');
  const ocrFileEl = root.querySelector('#cp-ocr-file');
  const ocrDropEl = root.querySelector('#cp-ocr-drop');
  const ocrProgressWrap = root.querySelector('#cp-ocr-progress-wrap');
  const ocrProgressBar = root.querySelector('#cp-ocr-progress-bar');
  const ocrStatusEl = root.querySelector('#cp-ocr-status');

  let carols = [];
  let filterMode = 'active';
  let editingId = null;
  let ocrBusy = false;
  let verseCards = []; // [{text, active}] mirrored from the textareas

  // ---- verse cards (REQ-photo step 2/3): one big textarea per verse, the „aktywna” toggle above it ----
  function readCards() {
    verseCards = [...verseListEl.querySelectorAll('.cp-verse')].map((el) => ({
      text: el.querySelector('textarea').value,
      active: el.querySelector('.cp-verse-toggle').getAttribute('aria-pressed') !== 'false',
    }));
    return verseCards;
  }
  function renderCards(cards) {
    const list = cards.length ? cards : [{ text: '', active: true }];
    verseListEl.replaceChildren(
      ...list.map((v, i) => {
        const card = document.createElement('div');
        card.className = `cp-verse${v.active ? '' : ' off'}`;
        const head = document.createElement('div');
        head.className = 'cp-verse-head';
        const label = document.createElement('span');
        label.textContent = `Zwrotka ${i + 1}`;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'cp-verse-toggle';
        toggle.setAttribute('aria-pressed', String(v.active));
        toggle.textContent = v.active ? '✓ aktywna' : 'wyłączona';
        head.append(label, toggle);
        const ta = document.createElement('textarea');
        ta.className = 'cp-textarea';
        ta.value = v.text;
        ta.setAttribute('aria-label', `Zwrotka ${i + 1}`);
        card.append(head, ta);
        return card;
      })
    );
    readCards();
  }
  function editorState() {
    return { editingId, title: titleEl.value, refrain: refrainEl.value, verses: readCards() };
  }
  let editorBaseline = JSON.stringify({ title: '', refrain: '', verses: [{ text: '', active: true }] });
  const snapshot = (st) => JSON.stringify({ title: st.title, refrain: st.refrain, verses: st.verses });

  function syncCarolsDirty() {
    const st = editorState();
    const changed = snapshot(st) !== editorBaseline;
    setAdminDirty('carols', ocrBusy || changed);
    if (changed) saveDraft(localStorage, st);
    else clearDraft(localStorage);
  }
  verseListEl.addEventListener('click', (e) => {
    const tg = e.target.closest('.cp-verse-toggle');
    if (!tg) return;
    const on = tg.getAttribute('aria-pressed') === 'false';
    const cards = readCards();
    if (!on && cards.filter((c) => c.active && c.text.trim()).length <= 1) {
      setStatus(saveStatusEl, 'Co najmniej jedna zwrotka musi zostać aktywna.', 'err');
      return;
    }
    tg.setAttribute('aria-pressed', String(on));
    tg.textContent = on ? '✓ aktywna' : 'wyłączona';
    tg.closest('.cp-verse').classList.toggle('off', !on);
    syncCarolsDirty();
  });
  verseListEl.addEventListener('input', syncCarolsDirty);
  // A blank line inside a verse makes a new verse when the field is left (paste of a whole carol, OCR edits).
  verseListEl.addEventListener('focusout', (e) => {
    if (!e.target.matches('textarea')) return;
    const cards = readCards();
    if (!cards.some((c) => splitVerseText(c.text).length > 1)) return;
    renderCards(cards.flatMap((c) => {
      const parts = splitVerseText(c.text);
      return parts.length > 1 ? parts.map((text) => ({ text, active: c.active })) : [c];
    }));
    syncCarolsDirty();
  });

  function setStatus(el, text, cls = '') {
    el.textContent = text;
    el.className = `cp-status${cls ? ` ${cls}` : ''}`;
  }

  function resetEditor() {
    editingId = null;
    headingEl.textContent = 'Dodaj nową kolędę';
    editingIdEl.textContent = '';
    titleEl.value = '';
    renderCards([]);
    refrainEl.value = '';
    editorBaseline = snapshot(editorState());
    clearDraft(localStorage);
    setStatus(saveStatusEl, '');
    syncCarolsDirty();
  }

  function loadIntoEditor(c) {
    editingId = c.id;
    headingEl.textContent = `Edycja: ${c.title}`;
    editingIdEl.textContent = `#${c.n} · ${c.id}`;
    titleEl.value = c.title || '';
    const off = new Set(Array.isArray(c.inactive) ? c.inactive : []);
    renderCards((c.verses || []).map((v, i) => ({ text: Array.isArray(v) ? v.join('\n') : String(v || ''), active: !off.has(i) })));
    refrainEl.value = Array.isArray(c.refrain) ? c.refrain.join('\n') : '';
    editorBaseline = snapshot(editorState());
    setStatus(saveStatusEl, 'Wprowadź poprawki i kliknij „Zapisz”.');
    syncCarolsDirty();
    titleEl.focus();
  }

  // Q3: full-text search (carol-search.js, shared with the songbook) loads on the first focus of the box.
  // The 5 hand-timed carols come without text from the API, so their words are taken from carols.js.
  let carolSearch = null;
  let searchLoading = false;
  let searchIndex = null;
  let searchIndexOf = null;
  let timedById = new Map();
  const SEARCH_LIMIT = 50;
  function loadSearch() {
    if (carolSearch || searchLoading) return;
    searchLoading = true;
    Promise.all([import('./carol-search.js'), import('./carols.js')])
      .then(([m, timed]) => {
        carolSearch = m;
        timedById = new Map(timed.CAROLS.map((c) => [c.id, c]));
        renderList();
      })
      .catch(() => {})
      .finally(() => {
        searchLoading = false;
      });
  }
  function currentIndex() {
    if (searchIndexOf !== carols) {
      const docs = carols.map((c) => {
        const timed = c.verses ? null : timedById.get(c.id);
        return timed ? { ...c, verses: timed.verses } : c;
      });
      searchIndex = carolSearch.buildIndex(docs);
      searchIndexOf = carols;
    }
    return searchIndex;
  }

  function passesFilter(c) {
    if (filterMode === 'active' && c.hidden) return false;
    if (filterMode === 'hidden' && !c.hidden) return false;
    if (filterMode === 'custom' && c.source !== 'custom') return false;
    return true;
  }

  function rowHtml(c, hit) {
    const badge =
      c.source === 'timed'
        ? '<span class="cp-badge">Ręczna ★</span>'
        : c.source === 'custom'
          ? '<span class="cp-badge cp-badge-custom">Własna</span>'
          : '<span class="cp-badge">koledy.eu</span>';
    const toPlaylist = c.hidden ? '' : `<button type="button" class="cp-sm-btn" data-act="playlist" data-id="${esc(c.id)}">+ do playlisty</button>`;
    const actions = c.protected
      ? `<span style="font-size:0.72rem;color:var(--muted);">Chroniona</span>${toPlaylist}`
      : `${toPlaylist}
        <button type="button" class="cp-sm-btn" data-act="edit" data-id="${esc(c.id)}">Edytuj</button>
        ${
          c.hidden
            ? `<button type="button" class="cp-sm-btn" data-act="restore" data-id="${esc(c.id)}">Przywróć</button>`
            : `<button type="button" class="cp-sm-btn danger" data-act="hide" data-id="${esc(c.id)}">${c.source === 'custom' ? 'Usuń' : 'Ukryj'}</button>`
        }
      `;
    // With a search hit, title and snippet are filled from text nodes + <mark> after parsing (never as HTML).
    return `
      <div class="cp-row${c.hidden ? ' hidden-carol' : ''}">
        <div class="cp-row-info">
          <div class="cp-row-title">${hit ? '' : esc(c.title)}</div>
          <div class="cp-row-sub">
            <span>#${c.n}</span>
            ${badge}
            ${c.versesCount ? `<span>${c.inactive?.length ? `${c.versesCount - c.inactive.length} z ${c.versesCount}` : c.versesCount} zwr.</span>` : ''}
            ${c.hidden ? '<span>(ukryta)</span>' : ''}
          </div>
          ${hit && hit.snippet.text ? '<div class="cp-row-snip"></div>' : ''}
        </div>
        <div class="cp-row-actions">${actions}</div>
      </div>
    `;
  }

  function renderList() {
    const raw = searchEl.value.trim();
    let rows;
    let total = 0;
    if (raw && carolSearch) {
      const byNumber = /^\d+$/.test(raw) ? carols.filter((c) => String(c.n) === raw && passesFilter(c)) : [];
      const r = carolSearch.search(currentIndex(), raw, { limit: Infinity });
      const hits = (r ? r.results : []).filter((h) => passesFilter(h.carol) && !byNumber.includes(h.carol));
      rows = byNumber.map((c) => ({ c, hit: null })).concat(hits.map((h) => ({ c: h.carol, hit: h })));
      total = rows.length;
      rows = rows.slice(0, SEARCH_LIMIT);
    } else {
      const q = raw.toLowerCase();
      rows = carols
        .filter((c) => passesFilter(c) && (!q || c.title.toLowerCase().includes(q) || String(c.n) === q || c.id.includes(q)))
        .map((c) => ({ c, hit: null }));
      total = rows.length;
    }

    if (rows.length === 0) {
      listEl.innerHTML = `<div style="padding:18px;text-align:center;color:var(--muted);font-size:0.84rem;">Brak kolęd pasujących do filtra.</div>`;
      return;
    }

    const tpl = document.createElement('template');
    tpl.innerHTML = rows.map(({ c, hit }) => rowHtml(c, hit)).join('');
    const els = tpl.content.querySelectorAll('.cp-row');
    rows.forEach(({ hit }, i) => {
      if (!hit) return;
      els[i].querySelector('.cp-row-title').appendChild(carolSearch.renderMarked(document, hit.title));
      const snip = els[i].querySelector('.cp-row-snip');
      if (snip) snip.appendChild(carolSearch.renderMarked(document, hit.snippet));
    });
    if (total > rows.length) {
      const more = document.createElement('div');
      more.className = 'cp-more';
      more.textContent = t('songbook.more', { n: rows.length, total });
      tpl.content.appendChild(more);
    }
    listEl.replaceChildren(tpl.content);
  }

  async function refresh() {
    try {
      const res = await fetch('/api/admin/carols', { headers: getHeaders() });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Błąd pobierania');
      carols = data.carols || [];
      const activeCount = carols.filter((c) => !c.hidden).length;
      metaEl.textContent = `${activeCount} aktywnych kolęd (5 ręcznych + ${data.pack?.count || 0} w paczce · wer. ${data.pack?.ver || '—'})`;
      renderList();
    } catch (err) {
      metaEl.textContent = `Błąd ładowania śpiewnika: ${err.message}`;
    }
  }

  async function runOcrOnFile(file) {
    if (!file) return;
    ocrBusy = true;
    syncCarolsDirty();
    ocrProgressWrap.hidden = false;
    ocrProgressBar.style.width = '8%';
    setStatus(ocrStatusEl, 'Ładuję silnik OCR (tesseract.js · język polski)…');
    try {
      const mod = await loadTesseract();
      const Tesseract = mod.default || mod;
      const worker = await Tesseract.createWorker('pol', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            const pct = Math.max(10, Math.round(m.progress * 100));
            ocrProgressBar.style.width = `${pct}%`;
            setStatus(ocrStatusEl, `Rozpoznawanie tekstu (PL): ${pct}%…`);
          } else if (m.status) {
            setStatus(ocrStatusEl, `OCR: ${m.status}…`);
          }
        },
      });
      const result = await worker.recognize(file);
      await worker.terminate();

      const draft = ocrToDraft(result?.data?.text || '', { hasTitle: Boolean(titleEl.value.trim()) });
      if (!draft.title && !draft.verses.length) {
        setStatus(ocrStatusEl, 'Nie rozpoznano tekstu na zdjęciu. Spróbuj wyraźniejszego ujęcia.', 'err');
        return;
      }

      // The draft: editable, nothing published until „Zapisz”.
      if (draft.title) titleEl.value = draft.title;
      const kept = readCards().filter((c) => c.text.trim());
      renderCards(kept.concat(draft.verses.map((text) => ({ text, active: true }))));
      ocrProgressBar.style.width = '100%';
      setStatus(ocrStatusEl, 'Rozpoznano tekst — popraw polskie znaki, wybierz aktywne zwrotki i kliknij „Zapisz”.', 'ok');
    } catch (err) {
      setStatus(ocrStatusEl, `Błąd OCR: ${err.message}`, 'err');
    } finally {
      ocrBusy = false;
      ocrFileEl.value = '';
      ocrCameraEl.value = '';
      syncCarolsDirty();
    }
  }

  searchEl.addEventListener('focus', loadSearch);
  searchEl.addEventListener('input', () => {
    loadSearch();
    renderList();
  });
  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    filterMode = btn.dataset.filter;
    filtersEl.querySelectorAll('.cp-chip').forEach((b) => b.classList.toggle('active', b === btn));
    renderList();
  });

  listEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const { act, id } = btn.dataset;
    const found = carols.find((c) => c.id === id);
    if (!found) return;

    if (act === 'edit') {
      loadIntoEditor(found);
      return;
    }

    if (act === 'playlist') {
      addToPlaylist(found.id, found.title, btn);
      return;
    }

    if (act === 'hide') {
      const permanent = found.source === 'custom' ? '?permanent=1' : '';
      const res = await fetch(`/api/admin/carols/${encodeURIComponent(id)}${permanent}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.ok) {
        if (editingId === id) resetEditor();
        setStatus(saveStatusEl, found.source === 'custom' ? 'Usunięto kolędę.' : 'Ukryto kolędę ze śpiewnika.', 'ok');
        await refresh();
        opts.onChanged?.(data.pack);
      } else {
        setStatus(saveStatusEl, `Błąd: ${data.error}`, 'err');
      }
      return;
    }

    if (act === 'restore') {
      const res = await fetch(`/api/admin/carols/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.ok) {
        setStatus(saveStatusEl, 'Przywrócono kolędę do śpiewnika.', 'ok');
        await refresh();
        opts.onChanged?.(data.pack);
      }
    }
  });

  titleEl.addEventListener('input', syncCarolsDirty);
  refrainEl.addEventListener('input', syncCarolsDirty);

  // REQ-photo step 4: the playlist itself is fable's (admin.js listens and answers with 'cantare:playlist-added').
  let playlistNoteEl = null;
  function addToPlaylist(id, title, nearEl) {
    playlistNoteEl = nearEl;
    window.dispatchEvent(new CustomEvent('cantare:playlist-add', { detail: { id, title } }));
  }
  window.addEventListener('cantare:playlist-added', (e) => {
    const d = e.detail || {};
    setStatus(saveStatusEl, d.message || '', d.ok === false ? 'err' : 'ok');
    if (playlistNoteEl && playlistNoteEl.isConnected && playlistNoteEl.dataset.act === 'playlist') {
      // The row says what happened („Dodano do playlisty.” / „Już na liście.”); a failure leaves the action as it was.
      if (d.ok !== false && d.message) playlistNoteEl.textContent = d.message;
    }
    playlistNoteEl = null;
  });

  async function saveCarol(thenPlaylist) {
    setStatus(saveStatusEl, 'Zapisuję…');
    try {
      const parts = readCards().flatMap((c) => splitVerseText(c.text).map((text) => ({ text, active: c.active })));
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        title: titleEl.value.trim(),
        verses: parts.map((p) => p.text),
        active: parts.map((p) => p.active),
        refrain: refrainEl.value.trim() || undefined,
      };
      const res = await fetch('/api/admin/carols', {
        method: 'POST',
        headers: getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Błąd zapisu');
      resetEditor();
      setStatus(saveStatusEl, `Zapisano „${data.carol.title}” (#${data.carol.n}). Paczka zaktualizowana.`, 'ok');
      await refresh();
      opts.onChanged?.(data.pack);
      notifyAdminSaved('carols');
      if (thenPlaylist) addToPlaylist(data.carol.id, data.carol.title, null);
    } catch (err) {
      setStatus(saveStatusEl, err.message === 'NO_ACTIVE_VERSE' ? 'Co najmniej jedna zwrotka musi zostać aktywna.' : `Błąd: ${err.message}`, 'err');
    }
  }
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    saveCarol(false);
  });
  btnSavePlaylist.addEventListener('click', () => {
    if (formEl.reportValidity()) saveCarol(true);
  });

  btnNew.addEventListener('click', () => {
    resetEditor();
    titleEl.focus();
  });
  btnReset.addEventListener('click', resetEditor);

  ocrFileEl.addEventListener('change', () => {
    const f = ocrFileEl.files?.[0];
    if (f) runOcrOnFile(f);
  });
  ocrCameraEl.addEventListener('change', () => {
    const f = ocrCameraEl.files?.[0];
    if (f) runOcrOnFile(f);
  });

  ocrDropEl.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  ocrDropEl.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f && f.type.startsWith('image/')) runOcrOnFile(f);
  });
  formEl.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          runOcrOnFile(f);
          break;
        }
      }
    }
  });

  // A draft left by a reload, a crash or a phone call comes back as it was.
  const saved = loadDraft(localStorage);
  renderCards(saved ? saved.verses : []);
  if (saved) {
    editingId = saved.editingId;
    titleEl.value = saved.title;
    refrainEl.value = saved.refrain;
    if (editingId) {
      headingEl.textContent = `Edycja: ${saved.title}`;
      editingIdEl.textContent = editingId;
    }
    setStatus(saveStatusEl, 'Przywrócono niezapisany szkic. Nic nie zostało opublikowane.', 'ok');
  }
  syncCarolsDirty();

  refresh();
  return { refresh, resetEditor };
}

export const initAdminCarols = mountCarolsAdmin;
export default mountCarolsAdmin;

// Auto-mount if imported without explicit call and #carols-panel is present
if (typeof document !== 'undefined') {
  queueMicrotask(() => {
    const el = document.getElementById('carols-panel');
    if (el && el.dataset.carolsMounted !== '1') {
      mountCarolsAdmin(el);
    }
  });
}
